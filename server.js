'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const { Game } = require('./src/game');
const { loadQuizzes, quizSummaries } = require('./src/quizzes');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const quizzes = loadQuizzes();
console.log(`Loaded ${quizzes.size} quiz(zes).`);

// REST endpoint the host page uses to populate its quiz picker.
app.get('/api/quizzes', (_req, res) => {
  res.json(quizSummaries(quizzes));
});

// ---------------------------------------------------------------------------
// In-memory game registry.
// ---------------------------------------------------------------------------
const games = new Map(); // pin -> Game
const questionTimers = new Map(); // pin -> Timeout

function generatePin() {
  let pin;
  do {
    pin = String(Math.floor(100000 + Math.random() * 900000));
  } while (games.has(pin));
  return pin;
}

function clearQuestionTimer(pin) {
  const t = questionTimers.get(pin);
  if (t) {
    clearTimeout(t);
    questionTimers.delete(pin);
  }
}

/** Broadcast the current lobby roster to the host. */
function sendLobby(game) {
  io.to(game.hostId).emit('lobby:update', {
    players: game.playerList(),
    count: game.playerCount,
  });
}

/** Move to the next question, or end the game if there are none left. */
function advance(game) {
  clearQuestionTimer(game.pin);
  const payload = game.nextQuestion();

  if (!payload) {
    const podium = game.podium();
    io.to(game.pin).emit('game:over', podium);
    io.to(game.hostId).emit('game:over', podium);
    return;
  }

  // Host gets the full question (with answer options to display).
  const q = game.currentQuestion;
  io.to(game.hostId).emit('host:question', {
    ...payload,
    answers: q.answers.map((a, i) => ({ index: i, text: a.text })),
  });

  // Players get answer buttons only.
  for (const player of game.players.values()) {
    io.to(player.id).emit('player:question', {
      index: payload.index,
      total: payload.total,
      answerCount: payload.answers.length,
      timeLimitMs: payload.timeLimitMs,
    });
  }

  // Auto-reveal when the timer expires.
  const timer = setTimeout(() => finishQuestion(game), payload.timeLimitMs + 500);
  questionTimers.set(game.pin, timer);
}

/** Lock the current question, score it, and broadcast results. */
function finishQuestion(game) {
  if (game.phase !== 'question') return;
  clearQuestionTimer(game.pin);

  const results = game.revealAnswer();

  io.to(game.hostId).emit('host:reveal', results);

  for (const player of game.players.values()) {
    io.to(player.id).emit('player:reveal', game.playerResult(player.id));
  }
}

// ---------------------------------------------------------------------------
// Socket wiring.
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  // --- Host creates a game -------------------------------------------------
  socket.on('host:create', ({ quizId } = {}, ack) => {
    const quiz = quizzes.get(quizId);
    if (!quiz) {
      if (ack) ack({ ok: false, error: 'Unknown quiz.' });
      return;
    }
    const pin = generatePin();
    const game = new Game(pin, socket.id, quiz);
    games.set(pin, game);
    socket.join(pin);
    socket.data.pin = pin;
    socket.data.role = 'host';
    if (ack) ack({ ok: true, pin, title: quiz.title, questionCount: quiz.questions.length });
  });

  // --- Host starts / advances the game ------------------------------------
  socket.on('host:start', () => {
    const game = games.get(socket.data.pin);
    if (!game || game.hostId !== socket.id) return;
    if (game.phase !== 'lobby') return;
    if (game.playerCount === 0) {
      io.to(game.hostId).emit('host:error', 'Wait for at least one player to join.');
      return;
    }
    advance(game);
  });

  socket.on('host:next', () => {
    const game = games.get(socket.data.pin);
    if (!game || game.hostId !== socket.id) return;
    if (game.phase !== 'reveal') return;
    advance(game);
  });

  // Host can skip the timer and reveal early.
  socket.on('host:skip', () => {
    const game = games.get(socket.data.pin);
    if (!game || game.hostId !== socket.id) return;
    finishQuestion(game);
  });

  // --- Player joins --------------------------------------------------------
  socket.on('player:join', ({ pin, name } = {}, ack) => {
    const game = games.get(String(pin || '').trim());
    if (!game) {
      if (ack) ack({ ok: false, error: 'No game found with that PIN.' });
      return;
    }
    const result = game.addPlayer(socket.id, name);
    if (!result.ok) {
      if (ack) ack(result);
      return;
    }
    socket.join(game.pin);
    socket.data.pin = game.pin;
    socket.data.role = 'player';
    if (ack) ack({ ok: true, name: result.name, title: game.quiz.title });
    sendLobby(game);
  });

  // --- Player answers ------------------------------------------------------
  socket.on('player:answer', ({ answerIndex } = {}, ack) => {
    const game = games.get(socket.data.pin);
    if (!game) return;
    const accepted = game.submitAnswer(socket.id, Number(answerIndex));
    if (ack) ack({ ok: accepted });
    if (!accepted) return;

    io.to(game.hostId).emit('host:answer-count', {
      answered: game.answerCount(),
      total: game.playerCount,
    });

    // If everyone has answered, reveal immediately instead of waiting.
    if (game.allAnswered()) {
      finishQuestion(game);
    }
  });

  // --- Disconnect handling -------------------------------------------------
  socket.on('disconnect', () => {
    const pin = socket.data.pin;
    if (!pin) return;
    const game = games.get(pin);
    if (!game) return;

    if (socket.data.role === 'host') {
      // Host left: tear the game down and notify players.
      clearQuestionTimer(pin);
      io.to(pin).emit('game:aborted', 'The host disconnected. Game over.');
      games.delete(pin);
    } else {
      game.removePlayer(socket.id);
      sendLobby(game);
      // A departure might mean everyone remaining has already answered.
      if (game.phase === 'question' && game.allAnswered()) {
        finishQuestion(game);
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n  Kahoot Function running`);
  console.log(`  Host a game:   http://localhost:${PORT}/host.html`);
  console.log(`  Join a game:   http://localhost:${PORT}/\n`);
});
