// Unit smoke test of the game engine (no network).
const assert = require('assert');
const { Game, computePoints } = require('../src/game');

const quiz = {
  title: 'T',
  questions: [
    { question: 'Q1', timeLimit: 20, answers: [
      { text: 'A', correct: true }, { text: 'B' }, { text: 'C' }, { text: 'D' } ] },
    { question: 'Q2', timeLimit: 10, answers: [
      { text: 'A' }, { text: 'B', correct: true } ] },
  ],
};

// Scoring bounds
assert.strictEqual(computePoints(0, 20000), 1000);
assert.strictEqual(computePoints(20000, 20000), 500);
assert.ok(computePoints(10000, 20000) === 750);

const g = new Game('123456', 'host1', quiz);
assert.strictEqual(g.phase, 'lobby');

// Join
assert.ok(g.addPlayer('p1', 'Alice').ok);
assert.ok(g.addPlayer('p2', 'Bob').ok);
assert.strictEqual(g.addPlayer('p3', 'alice').ok, false, 'dup name rejected');
assert.strictEqual(g.playerCount, 2);

// Cannot answer before start
assert.strictEqual(g.submitAnswer('p1', 0), false);

// Q1
const q1 = g.nextQuestion();
assert.strictEqual(q1.index, 0);
assert.strictEqual(g.phase, 'question');
assert.ok(!('correct' in q1.answers[0]), 'correct flag not leaked to players');

assert.ok(g.submitAnswer('p1', 0), 'Alice correct');
assert.strictEqual(g.submitAnswer('p1', 1), false, 'no double answer');
assert.ok(g.submitAnswer('p2', 1), 'Bob wrong');
assert.ok(g.allAnswered());

const r1 = g.revealAnswer();
assert.deepStrictEqual(r1.correctIndexes, [0]);
assert.strictEqual(r1.tallies[0], 1);
assert.strictEqual(r1.tallies[1], 1);
const alice = g.players.get('p1');
const bob = g.players.get('p2');
assert.ok(alice.score > 0, 'Alice scored');
assert.strictEqual(bob.score, 0, 'Bob scored nothing');
assert.strictEqual(alice.streak, 1);

// Player result
const pr = g.playerResult('p1');
assert.strictEqual(pr.correct, true);
assert.strictEqual(pr.rank, 1);

// Q2
const q2 = g.nextQuestion();
assert.strictEqual(q2.index, 1);
assert.ok(g.submitAnswer('p2', 1), 'Bob correct now');
g.revealAnswer();
assert.ok(bob.score > 0, 'Bob scored on Q2');

// End
assert.strictEqual(g.nextQuestion(), null);
assert.strictEqual(g.phase, 'ended');
const podium = g.podium();
assert.strictEqual(podium.standings.length, 2);
assert.strictEqual(podium.standings[0].rank, 1);

// Disconnect frees the name
g.removePlayer('p1');
assert.strictEqual(g.playerCount, 1);

console.log('ALL ENGINE TESTS PASSED');
