/* Host client: create a game, run the lobby, drive questions and results. */
(function () {
  "use strict";

  const socket = io();
  const SHAPES = ["▲", "◆", "●", "■"];

  const setupScreen = document.getElementById("setup-screen");
  const hostScreen = document.getElementById("host-screen");
  const setupForm = document.getElementById("setup-form");
  const setupError = document.getElementById("setup-error");
  const quizSelect = document.getElementById("quiz-select");

  let pin = "";
  let currentQuestion = null; // host's copy, including answer text
  let countdownTimer = null;

  // --- Load quiz list ------------------------------------------------------
  fetch("/api/quizzes")
    .then((r) => r.json())
    .then((list) => {
      if (!list.length) {
        setupError.textContent = "No quizzes found in the /quizzes folder.";
        return;
      }
      quizSelect.innerHTML = list
        .map(
          (q) =>
            `<option value="${q.id}">${escapeHtml(q.title)} · ${
              q.questionCount
            } questions</option>`
        )
        .join("");
    })
    .catch(() => {
      setupError.textContent = "Could not load quizzes.";
    });

  // --- Create game ---------------------------------------------------------
  setupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    setupError.textContent = "";
    const quizId = quizSelect.value;
    socket.emit("host:create", { quizId }, (res) => {
      if (!res || !res.ok) {
        setupError.textContent = (res && res.error) || "Could not create game.";
        return;
      }
      pin = res.pin;
      setupScreen.classList.add("hidden");
      hostScreen.classList.remove("hidden");
      renderLobby({ players: [], count: 0 }, res.title);
    });
  });

  // --- Lobby ---------------------------------------------------------------
  let currentTitle = "";

  socket.on("lobby:update", (data) => {
    renderLobby(data, currentTitle);
  });

  function renderLobby(data, title) {
    if (title) currentTitle = title;
    render(`
      <div class="pin-box">
        <div class="label">Game PIN — join at this site's home page</div>
        <div class="pin">${pin}</div>
      </div>
      <div class="pill">${escapeHtml(currentTitle)}</div>
      <div class="pill">${data.count} player${data.count === 1 ? "" : "s"} joined</div>
      <div class="player-grid" id="players">
        ${data.players
          .map((p) => `<div class="player-chip">${escapeHtml(p.name)}</div>`)
          .join("")}
      </div>
      <button class="primary" id="start-btn" ${
        data.count === 0 ? "disabled" : ""
      }>Start game</button>
      <div class="error" id="host-error"></div>
    `);
    const startBtn = document.getElementById("start-btn");
    if (startBtn) {
      startBtn.addEventListener("click", () => {
        startBtn.disabled = true;
        socket.emit("host:start");
      });
    }
  }

  socket.on("host:error", (msg) => {
    const el = document.getElementById("host-error");
    if (el) el.textContent = msg;
    const startBtn = document.getElementById("start-btn");
    if (startBtn) startBtn.disabled = false;
  });

  // --- Question ------------------------------------------------------------
  socket.on("host:question", (q) => {
    currentQuestion = q;
    renderQuestion(q, 0);
    startCountdown(q.timeLimitMs);
  });

  socket.on("host:answer-count", (c) => {
    const el = document.getElementById("answer-count");
    if (el) el.textContent = `${c.answered} / ${c.total} answered`;
  });

  function renderQuestion(q, answered) {
    const answers = q.answers
      .map(
        (a, i) =>
          `<div class="answer a${i}">
             <span class="shape">${SHAPES[i]}</span>
             <span>${escapeHtml(a.text)}</span>
           </div>`
      )
      .join("");
    render(`
      <div class="status-row">
        <div class="pill">Question ${q.index + 1} / ${q.total}</div>
        <div class="timer" id="timer">${Math.ceil(q.timeLimitMs / 1000)}</div>
      </div>
      <div class="question-text">${escapeHtml(q.question)}</div>
      <div class="pill" id="answer-count">0 / — answered</div>
      <div class="answer-grid">${answers}</div>
      <button id="skip-btn">Skip to results</button>
    `);
    const skipBtn = document.getElementById("skip-btn");
    if (skipBtn) skipBtn.addEventListener("click", () => socket.emit("host:skip"));
  }

  // --- Reveal --------------------------------------------------------------
  socket.on("host:reveal", (r) => {
    stopCountdown();
    renderReveal(r);
  });

  function renderReveal(r) {
    const q = currentQuestion;
    const maxTally = Math.max(1, ...r.tallies);
    const bars = q.answers
      .map((a, i) => {
        const isCorrect = r.correctIndexes.includes(i);
        const height = Math.round((r.tallies[i] / maxTally) * 100);
        return `
          <div class="bar-col">
            <div class="bar a${i}" style="height:${height}%">${r.tallies[i]}</div>
            <div class="bar-shape ${isCorrect ? "correct" : ""}">${SHAPES[i]}</div>
          </div>`;
      })
      .join("");

    const correctText = q.answers
      .filter((_, i) => r.correctIndexes.includes(i))
      .map((a) => escapeHtml(a.text))
      .join(", ");

    const lb = r.leaderboard
      .map(
        (p, i) => `
          <div class="lb-row">
            <span class="rank">${i + 1}</span>
            <span class="name">${escapeHtml(p.name)}</span>
            <span class="score">${p.score}</span>
          </div>`
      )
      .join("");

    render(`
      <div class="pill">Correct answer: ${correctText}</div>
      <div class="bar-chart">${bars}</div>
      <div class="leaderboard">${lb || '<div class="lb-row">No scores yet</div>'}</div>
      <button class="primary" id="next-btn">Next</button>
    `);
    document
      .getElementById("next-btn")
      .addEventListener("click", () => socket.emit("host:next"));
  }

  // --- Game over -----------------------------------------------------------
  socket.on("game:over", (podium) => {
    stopCountdown();
    renderPodium(podium);
  });

  function renderPodium(podium) {
    const top = podium.top;
    const order = [1, 0, 2]; // second, first, third for visual layout
    const classes = ["first", "second", "third"];
    const medals = ["🥇", "🥈", "🥉"];

    const cols = order
      .map((idx) => {
        const p = top[idx];
        if (!p) return "";
        return `
          <div class="podium-col ${classes[idx]}">
            <div class="medal">${medals[idx]}</div>
            <div class="podium-block">
              <div>${escapeHtml(p.name)}</div>
              <div class="score">${p.score}</div>
            </div>
          </div>`;
      })
      .join("");

    const rest = podium.standings
      .slice(3)
      .map(
        (p) => `
          <div class="lb-row">
            <span class="rank">${p.rank}</span>
            <span class="name">${escapeHtml(p.name)}</span>
            <span class="score">${p.score}</span>
          </div>`
      )
      .join("");

    render(`
      <h1 class="logo">Results</h1>
      <div class="podium">${cols}</div>
      <div class="leaderboard" style="margin-top:24px">${rest}</div>
      <button class="primary" onclick="location.reload()">New game</button>
    `);
  }

  // --- Helpers -------------------------------------------------------------
  function render(html) {
    stopCountdown();
    hostScreen.innerHTML = html;
  }

  function startCountdown(ms) {
    const el = document.getElementById("timer");
    let remaining = Math.ceil(ms / 1000);
    if (el) el.textContent = remaining;
    countdownTimer = setInterval(() => {
      remaining -= 1;
      const t = document.getElementById("timer");
      if (t) t.textContent = Math.max(remaining, 0);
      if (remaining <= 0) stopCountdown();
    }, 1000);
  }

  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
})();
