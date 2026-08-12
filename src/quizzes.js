'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Loads quiz definitions from the /quizzes directory. Each quiz is a JSON file:
 *
 *   {
 *     "title": "General Knowledge",
 *     "questions": [
 *       {
 *         "question": "What is the capital of France?",
 *         "timeLimit": 20,
 *         "answers": [
 *           { "text": "Paris",  "correct": true },
 *           { "text": "London", "correct": false },
 *           { "text": "Rome",   "correct": false },
 *           { "text": "Berlin", "correct": false }
 *         ]
 *       }
 *     ]
 *   }
 */

const QUIZ_DIR = path.join(__dirname, '..', 'quizzes');

function validateQuiz(quiz, source) {
  if (!quiz || typeof quiz.title !== 'string') {
    throw new Error(`${source}: quiz must have a string "title"`);
  }
  if (!Array.isArray(quiz.questions) || quiz.questions.length === 0) {
    throw new Error(`${source}: quiz must have a non-empty "questions" array`);
  }
  quiz.questions.forEach((q, qi) => {
    if (typeof q.question !== 'string' || !q.question.trim()) {
      throw new Error(`${source}: question ${qi} is missing text`);
    }
    if (!Array.isArray(q.answers) || q.answers.length < 2) {
      throw new Error(`${source}: question ${qi} needs at least 2 answers`);
    }
    if (q.answers.length > 4) {
      throw new Error(`${source}: question ${qi} has more than 4 answers`);
    }
    if (!q.answers.some((a) => a.correct)) {
      throw new Error(`${source}: question ${qi} has no correct answer`);
    }
  });
  return quiz;
}

function loadQuizzes() {
  const quizzes = new Map();
  let files = [];
  try {
    files = fs.readdirSync(QUIZ_DIR).filter((f) => f.endsWith('.json'));
  } catch (err) {
    console.warn(`Could not read quiz directory ${QUIZ_DIR}: ${err.message}`);
    return quizzes;
  }
  for (const file of files) {
    const id = path.basename(file, '.json');
    try {
      const raw = fs.readFileSync(path.join(QUIZ_DIR, file), 'utf8');
      const quiz = validateQuiz(JSON.parse(raw), file);
      quizzes.set(id, quiz);
    } catch (err) {
      console.error(`Skipping invalid quiz "${file}": ${err.message}`);
    }
  }
  return quizzes;
}

/** Summary list for the host's quiz picker. */
function quizSummaries(quizzes) {
  return [...quizzes.entries()].map(([id, quiz]) => ({
    id,
    title: quiz.title,
    questionCount: quiz.questions.length,
  }));
}

module.exports = { loadQuizzes, quizSummaries, validateQuiz };
