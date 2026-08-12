/* Player client: join a game, answer questions, see feedback. */
(function () {
  "use strict";

  const socket = io();

  const SHAPES = ["▲", "◆", "●", "■"];

  const joinScreen = document.getElementById("join-screen");
  const gameScreen = document.getElementById("game-screen");
  const joinForm = document.getElementById("join-form");
  const joinError = document.getElementById("join-error");

  let myName = "";
  let countdownTimer = null;

  // --- Join flow -----------------------------------------------------------
  joinForm.addEventListener("submit", (e) => {
    e.preventDefault();
    joinError.textContent = "";
    const pin = document.getElementById("pin").value.trim();
    const name = document.getElementById("name").value.trim();
    if (!pin || !name) return;

    socket.emit("player:join", { pin, name }, (res) => {
      if (!res || !res.ok) {
        joinError.textContent = (res && res.error) || "Could not join.";
        return;
      }
      myName = res.name;
      showGame();
      renderWaiting(`You're in, ${myName}!`, "Waiting for the host to start…");
    });
  });

  function showGame() {
    joinScreen.classList.add("hidden");
    gameScreen.classList.remove("hidden");
  }

  function render(html) {
    stopCountdown();
    gameScreen.innerHTML = html;
  }

  function renderWaiting(title, subtitle) {
    render(`
      <div class="pill">${escapeHtml(myName)}</div>
      <div class="waiting">${escapeHtml(title)}</div>
      <div class="spinner"></div>
      <p class="tagline">${escapeHtml(subtitle || "")}</p>
    `);
  }

  // --- Question ------------------------------------------------------------
  socket.on("player:question", (q) => {
    renderAnswerPad(q);
  });

  function renderAnswerPad(q) {
    const buttons = [];
    for (let i = 0; i < q.answerCount; i++) {
      buttons.push(
        `<button class="answer a${i}" data-index="${i}">
           <span class="shape">${SHAPES[i]}</span>
         </button>`
      );
    }
    render(`
      <div class="status-row">
        <div class="pill">Q${q.index + 1} / ${q.total}</div>
        <div class="timer" id="timer">–</div>
      </div>
      <div class="answer-grid answer-pad" id="pad">
        ${buttons.join("")}
      </div>
      <p class="tagline" id="pad-hint">Tap your answer!</p>
    `);

    const pad = document.getElementById("pad");
    pad.addEventListener("click", (e) => {
      const btn = e.target.closest("button.answer");
      if (!btn || pad.dataset.locked) return;
      pad.dataset.locked = "1";
      const index = Number(btn.dataset.index);
      btn.classList.add("chosen");
      // Dim the others.
      pad.querySelectorAll("button.answer").forEach((b) => {
        if (b !== btn) b.classList.add("dimmed");
      });
      document.getElementById("pad-hint").textContent = "Answer locked in!";
      socket.emit("player:answer", { answerIndex: index });
    });

    startCountdown(q.timeLimitMs, () => {
      if (!pad.dataset.locked) {
        pad.dataset.locked = "1";
        document.getElementById("pad-hint").textContent = "Time's up!";
      }
    });
  }

  // --- Reveal / feedback ---------------------------------------------------
  socket.on("player:reveal", (r) => {
    if (!r) return;
    const cls = r.correct ? "correct" : "wrong";
    let headline;
    if (!r.answered) headline = "Too slow!";
    else headline = r.correct ? "Correct!" : "Incorrect";

    const streakLine =
      r.correct && r.streak > 1
        ? `<div class="points">🔥 ${r.streak} in a row!</div>`
        : "";

    render(`
      <div class="feedback ${cls}">
        <p class="big">${headline}</p>
        ${r.correct ? `<div class="points">+${r.pointsThisRound} points</div>` : ""}
        ${streakLine}
        <div class="pill" style="margin-top:16px">
          ${escapeHtml(myName)} · ${r.totalScore} pts · #${r.rank}
        </div>
      </div>
    `);
  });

  // --- Game over -----------------------------------------------------------
  socket.on("game:over", (podium) => {
    const me = podium.standings.find((p) => p.name === myName);
    const rank = me ? me.rank : "–";
    const score = me ? me.score : 0;
    const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "🎉";
    render(`
      <div class="feedback">
        <p class="big">${medal}</p>
        <div class="waiting">You finished #${rank}</div>
        <div class="pill" style="margin-top:12px">${score} points</div>
        <p class="tagline" style="margin-top:20px">Thanks for playing, ${escapeHtml(
          myName
        )}!</p>
      </div>
    `);
  });

  socket.on("game:aborted", (msg) => {
    render(`<div class="waiting">${escapeHtml(msg || "Game ended.")}</div>`);
  });

  socket.on("disconnect", () => {
    if (!joinScreen.classList.contains("hidden")) return;
    renderWaiting("Connection lost", "Trying to reconnect…");
  });

  // --- Countdown helper ----------------------------------------------------
  function startCountdown(ms, onDone) {
    const el = document.getElementById("timer");
    let remaining = Math.ceil(ms / 1000);
    if (el) el.textContent = remaining;
    countdownTimer = setInterval(() => {
      remaining -= 1;
      if (el) el.textContent = Math.max(remaining, 0);
      if (remaining <= 0) {
        stopCountdown();
        if (onDone) onDone();
      }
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
