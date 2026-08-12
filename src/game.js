'use strict';

/**
 * Game engine: pure(ish) state machine for a single quiz session.
 *
 * A Game moves through these phases:
 *   'lobby'      -> players are joining, waiting for host to start
 *   'question'   -> a question is live and accepting answers
 *   'reveal'     -> answers are locked, correct answer + tally shown
 *   'scoreboard' -> leaderboard between questions
 *   'ended'      -> final podium
 *
 * The engine owns no networking; server.js wires Socket.IO events to it and
 * broadcasts the resulting state. This keeps the game logic easy to reason
 * about and to test in isolation.
 */

const MAX_POINTS = 1000;

/**
 * Kahoot-style scoring: correct answers earn points scaled by how quickly the
 * player responded. An instant correct answer earns close to the full amount;
 * an answer at the buzzer earns roughly half. Wrong answers earn nothing.
 *
 * @param {number} timeTakenMs  how long the player took to answer
 * @param {number} timeLimitMs  the question's time limit
 * @returns {number} points awarded (integer)
 */
function computePoints(timeTakenMs, timeLimitMs) {
  if (timeLimitMs <= 0) return MAX_POINTS;
  const fraction = Math.min(Math.max(timeTakenMs / timeLimitMs, 0), 1);
  return Math.round(MAX_POINTS * (1 - fraction / 2));
}

class Game {
  /**
   * @param {string} pin   the join code players type in
   * @param {string} hostId  the host's socket id
   * @param {object} quiz   { title, questions: [...] }
   */
  constructor(pin, hostId, quiz) {
    this.pin = pin;
    this.hostId = hostId;
    this.quiz = quiz;
    this.phase = 'lobby';
    this.players = new Map(); // socketId -> { id, name, score, streak }
    this.usedNames = new Set();
    this.currentIndex = -1;
    this.questionStartedAt = null;
    this.answers = new Map(); // socketId -> { answerIndex, timeTakenMs, points }
  }

  get currentQuestion() {
    return this.quiz.questions[this.currentIndex] || null;
  }

  get playerCount() {
    return this.players.size;
  }

  /** Add a player to the lobby. Returns { ok, error }. */
  addPlayer(socketId, rawName) {
    if (this.phase !== 'lobby') {
      return { ok: false, error: 'This game has already started.' };
    }
    const name = String(rawName || '').trim().slice(0, 20);
    if (!name) {
      return { ok: false, error: 'Please enter a nickname.' };
    }
    if (this.usedNames.has(name.toLowerCase())) {
      return { ok: false, error: 'That nickname is taken. Try another.' };
    }
    if (this.players.size >= 500) {
      return { ok: false, error: 'This game is full.' };
    }
    this.usedNames.add(name.toLowerCase());
    this.players.set(socketId, { id: socketId, name, score: 0, streak: 0 });
    return { ok: true, name };
  }

  removePlayer(socketId) {
    const player = this.players.get(socketId);
    if (player) {
      this.usedNames.delete(player.name.toLowerCase());
      this.players.delete(socketId);
      this.answers.delete(socketId);
    }
    return player;
  }

  /** The lobby list the host sees. */
  playerList() {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name }));
  }

  /** Advance to the next question. Returns the payload or null when finished. */
  nextQuestion() {
    this.currentIndex += 1;
    if (this.currentIndex >= this.quiz.questions.length) {
      this.phase = 'ended';
      return null;
    }
    this.phase = 'question';
    this.answers = new Map();
    this.questionStartedAt = Date.now();
    return this.questionForPlayers();
  }

  /** Question payload safe to send to players (no correct answer leaked). */
  questionForPlayers() {
    const q = this.currentQuestion;
    return {
      index: this.currentIndex,
      total: this.quiz.questions.length,
      question: q.question,
      answers: q.answers.map((a, i) => ({ index: i, text: a.text })),
      timeLimitMs: (q.timeLimit || 20) * 1000,
    };
  }

  /**
   * Record a player's answer. Ignores late answers, duplicate answers, and
   * answers when no question is live.
   * @returns {boolean} whether the answer was accepted
   */
  submitAnswer(socketId, answerIndex) {
    if (this.phase !== 'question') return false;
    if (!this.players.has(socketId)) return false;
    if (this.answers.has(socketId)) return false;

    const q = this.currentQuestion;
    if (answerIndex < 0 || answerIndex >= q.answers.length) return false;

    const timeTakenMs = Date.now() - this.questionStartedAt;
    const timeLimitMs = (q.timeLimit || 20) * 1000;
    if (timeTakenMs > timeLimitMs + 1500) return false; // grace for latency

    const isCorrect = !!q.answers[answerIndex].correct;
    const points = isCorrect ? computePoints(timeTakenMs, timeLimitMs) : 0;
    this.answers.set(socketId, { answerIndex, timeTakenMs, points, isCorrect });
    return true;
  }

  /** How many players have answered the live question. */
  answerCount() {
    return this.answers.size;
  }

  /** True once every connected player has answered. */
  allAnswered() {
    return this.players.size > 0 && this.answers.size >= this.players.size;
  }

  /**
   * Lock the question, apply scores, and build the reveal + scoreboard data.
   */
  revealAnswer() {
    this.phase = 'reveal';
    const q = this.currentQuestion;

    // Tally of how many chose each option.
    const tallies = q.answers.map(() => 0);
    for (const ans of this.answers.values()) {
      tallies[ans.answerIndex] += 1;
    }

    // Apply scoring and streak tracking.
    for (const player of this.players.values()) {
      const ans = this.answers.get(player.id);
      if (ans && ans.isCorrect) {
        player.streak += 1;
        // Small streak bonus, capped, to reward consistency.
        const streakBonus = Math.min(player.streak - 1, 5) * 20;
        ans.points += streakBonus;
        player.score += ans.points;
      } else {
        player.streak = 0;
      }
    }

    const correctIndexes = q.answers
      .map((a, i) => (a.correct ? i : -1))
      .filter((i) => i >= 0);

    return {
      index: this.currentIndex,
      correctIndexes,
      tallies,
      leaderboard: this.leaderboard(),
    };
  }

  /** Per-player result for their own screen after a reveal. */
  playerResult(socketId) {
    const player = this.players.get(socketId);
    if (!player) return null;
    const ans = this.answers.get(socketId);
    const rank = this.leaderboard().findIndex((p) => p.id === socketId) + 1;
    return {
      correct: !!(ans && ans.isCorrect),
      answered: !!ans,
      pointsThisRound: ans ? ans.points : 0,
      totalScore: player.score,
      streak: player.streak,
      rank,
    };
  }

  /** Top players, sorted by score descending. */
  leaderboard(limit = 5) {
    return [...this.players.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((p) => ({ id: p.id, name: p.name, score: p.score }));
  }

  /** Final podium (top 3) plus full standings. */
  podium() {
    const standings = [...this.players.values()]
      .sort((a, b) => b.score - a.score)
      .map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, score: p.score }));
    return { top: standings.slice(0, 3), standings };
  }
}

module.exports = { Game, computePoints, MAX_POINTS };
