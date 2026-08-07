// Data layer, backed by libSQL (the engine behind Turso's free hosted database).
//
// In production, set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (from a free
// Turso database) so your data lives in the cloud, independent of your
// host's filesystem — this is what lets Class Hub run on a $0 Render (or
// similar) instance with no persistent disk needed.
//
// If those env vars aren't set (e.g. while developing on your own machine),
// this automatically falls back to a local SQLite file at server/data/local.db
// — no setup required, same code path either way.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createClient } = require("@libsql/client");

const url = process.env.TURSO_DATABASE_URL || `file:${path.join(__dirname, "data", "local.db")}`;
const authToken = process.env.TURSO_AUTH_TOKEN; // only needed for a remote Turso URL

// libSQL's local-file mode needs the containing folder to already exist
if (url.startsWith("file:")) {
  const filePath = url.slice("file:".length);
  const dir = path.dirname(filePath);
  if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const client = createClient(authToken ? { url, authToken } : { url });

const STARTING_POINTS = 1000;

async function initDB() {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      key TEXT PRIMARY KEY,
      account_name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )
  `);
  // Migration: add a points column for anyone who already has a users table
  // from before the points system existed. Safe to run every time.
  try {
    await client.execute(`ALTER TABLE users ADD COLUMN points INTEGER NOT NULL DEFAULT ${STARTING_POINTS}`);
  } catch {
    // column already exists — fine, ignore
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      account_name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL,
      ts INTEGER NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      added_by TEXT NOT NULL,
      ts INTEGER NOT NULL
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS points_log (
      id TEXT PRIMARY KEY,
      user_key TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ts INTEGER NOT NULL
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS quiz_questions (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      points INTEGER NOT NULL DEFAULT 50
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL,
      user_key TEXT NOT NULL,
      score INTEGER NOT NULL,
      total_possible INTEGER NOT NULL,
      answers TEXT NOT NULL,
      submitted_at INTEGER NOT NULL,
      UNIQUE(quiz_id, user_key)
    )
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      points_value INTEGER NOT NULL DEFAULT 100,
      status TEXT NOT NULL DEFAULT 'open',
      correct_index INTEGER,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      resolved_at INTEGER
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS prediction_picks (
      id TEXT PRIMARY KEY,
      prediction_id TEXT NOT NULL,
      user_key TEXT NOT NULL,
      choice_index INTEGER NOT NULL,
      submitted_at INTEGER NOT NULL,
      UNIQUE(prediction_id, user_key)
    )
  `);
}

function rowToUser(row) {
  return {
    key: row.key,
    accountName: row.account_name,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    isAdmin: !!row.is_admin,
    points: row.points === undefined || row.points === null ? STARTING_POINTS : Number(row.points),
    createdAt: row.created_at,
  };
}
function rowToMessage(row) {
  return {
    id: row.id,
    accountName: row.account_name,
    displayName: row.display_name,
    isAdmin: !!row.is_admin,
    text: row.text,
    ts: row.ts,
  };
}
function rowToGame(row) {
  return { id: row.id, title: row.title, url: row.url, addedBy: row.added_by, ts: row.ts };
}

/* ---- users ---- */
async function getUserByKey(key) {
  const res = await client.execute({ sql: "SELECT * FROM users WHERE key = ?", args: [key] });
  return res.rows.length ? rowToUser(res.rows[0]) : null;
}

async function getAllUsers() {
  const res = await client.execute("SELECT * FROM users");
  const out = {};
  for (const row of res.rows) out[row.key] = rowToUser(row);
  return out;
}

async function upsertUser(user) {
  const existing = await getUserByKey(user.key);
  const points = user.points !== undefined ? user.points : (existing ? existing.points : STARTING_POINTS);
  await client.execute({
    sql: `
      INSERT INTO users (key, account_name, display_name, password_hash, is_admin, points, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        account_name = excluded.account_name,
        display_name = excluded.display_name,
        password_hash = excluded.password_hash,
        is_admin = excluded.is_admin,
        points = excluded.points
    `,
    args: [
      user.key,
      user.accountName,
      user.displayName,
      user.passwordHash,
      user.isAdmin ? 1 : 0,
      points,
      user.createdAt || Date.now(),
    ],
  });
}

/* ---- points ---- */
async function addPoints(userKey, delta, reason) {
  const user = await getUserByKey(userKey);
  if (!user) return null;
  const newPoints = Math.max(0, user.points + delta);
  await client.execute({ sql: "UPDATE users SET points = ? WHERE key = ?", args: [newPoints, userKey] });
  await client.execute({
    sql: "INSERT INTO points_log (id, user_key, delta, reason, ts) VALUES (?, ?, ?, ?, ?)",
    args: [crypto.randomUUID(), userKey, delta, reason, Date.now()],
  });
  return newPoints;
}

async function getPointsHistory(userKey, limit = 50) {
  const res = await client.execute({
    sql: "SELECT * FROM points_log WHERE user_key = ? ORDER BY ts DESC LIMIT ?",
    args: [userKey, limit],
  });
  return res.rows.map((r) => ({ id: r.id, delta: r.delta, reason: r.reason, ts: r.ts }));
}

async function getTopUsers(limit = 10) {
  const res = await client.execute({
    sql: "SELECT key, display_name, points FROM users ORDER BY points DESC, display_name ASC LIMIT ?",
    args: [limit],
  });
  return res.rows.map((r) => ({ key: r.key, displayName: r.display_name, points: Number(r.points) }));
}

async function getUserRank(userKey) {
  const user = await getUserByKey(userKey);
  if (!user) return null;
  const res = await client.execute({
    sql: "SELECT COUNT(*) as n FROM users WHERE points > ?",
    args: [user.points],
  });
  return Number(res.rows[0].n) + 1;
}

async function deleteUser(key) {
  await client.execute({ sql: "DELETE FROM users WHERE key = ?", args: [key] });
}

async function countAdmins() {
  const res = await client.execute("SELECT COUNT(*) as n FROM users WHERE is_admin = 1");
  return Number(res.rows[0].n);
}

/* ---- messages ---- */
async function getMessages(limit = 200) {
  const res = await client.execute({
    sql: "SELECT * FROM messages ORDER BY ts ASC LIMIT ?",
    args: [limit],
  });
  return res.rows.map(rowToMessage);
}

async function addMessage(message) {
  await client.execute({
    sql: `INSERT INTO messages (id, account_name, display_name, is_admin, text, ts) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [message.id, message.accountName, message.displayName, message.isAdmin ? 1 : 0, message.text, message.ts],
  });
  // keep the table from growing forever — trim anything past the most recent 200
  await client.execute(`
    DELETE FROM messages WHERE id NOT IN (
      SELECT id FROM messages ORDER BY ts DESC LIMIT 200
    )
  `);
}

async function deleteMessage(id) {
  await client.execute({ sql: "DELETE FROM messages WHERE id = ?", args: [id] });
}

/* ---- games ---- */
async function getGames() {
  const res = await client.execute("SELECT * FROM games ORDER BY ts ASC");
  return res.rows.map(rowToGame);
}

async function addGame(game) {
  await client.execute({
    sql: `INSERT INTO games (id, title, url, added_by, ts) VALUES (?, ?, ?, ?, ?)`,
    args: [game.id, game.title, game.url, game.addedBy, game.ts],
  });
}

async function deleteGame(id) {
  await client.execute({ sql: "DELETE FROM games WHERE id = ?", args: [id] });
}

/* ---- quizzes ---- */
async function createQuiz({ id, title, description, createdBy, createdAt, questions }) {
  await client.execute({
    sql: "INSERT INTO quizzes (id, title, description, created_by, created_at, is_open) VALUES (?, ?, ?, ?, ?, 1)",
    args: [id, title, description || "", createdBy, createdAt],
  });
  let position = 0;
  for (const q of questions) {
    await client.execute({
      sql: `INSERT INTO quiz_questions (id, quiz_id, position, question, options, correct_index, points)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [crypto.randomUUID(), id, position, q.question, JSON.stringify(q.options), q.correctIndex, q.points],
    });
    position += 1;
  }
}

async function getQuizzes() {
  const res = await client.execute("SELECT * FROM quizzes ORDER BY created_at DESC");
  const quizzes = [];
  for (const row of res.rows) {
    const qres = await client.execute({
      sql: "SELECT points FROM quiz_questions WHERE quiz_id = ?",
      args: [row.id],
    });
    const totalPoints = qres.rows.reduce((sum, r) => sum + Number(r.points), 0);
    quizzes.push({
      id: row.id,
      title: row.title,
      description: row.description,
      createdBy: row.created_by,
      createdAt: row.created_at,
      isOpen: !!row.is_open,
      questionCount: qres.rows.length,
      totalPoints,
    });
  }
  return quizzes;
}

async function getQuizMeta(id) {
  const res = await client.execute({ sql: "SELECT * FROM quizzes WHERE id = ?", args: [id] });
  if (!res.rows.length) return null;
  const row = res.rows[0];
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    createdBy: row.created_by,
    createdAt: row.created_at,
    isOpen: !!row.is_open,
  };
}

async function getQuizQuestions(quizId) {
  const res = await client.execute({
    sql: "SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY position ASC",
    args: [quizId],
  });
  return res.rows.map((r) => ({
    id: r.id,
    question: r.question,
    options: JSON.parse(r.options),
    correctIndex: r.correct_index,
    points: Number(r.points),
  }));
}

async function getQuizAttempt(quizId, userKey) {
  const res = await client.execute({
    sql: "SELECT * FROM quiz_attempts WHERE quiz_id = ? AND user_key = ?",
    args: [quizId, userKey],
  });
  if (!res.rows.length) return null;
  const r = res.rows[0];
  return {
    id: r.id,
    quizId: r.quiz_id,
    userKey: r.user_key,
    score: Number(r.score),
    totalPossible: Number(r.total_possible),
    answers: JSON.parse(r.answers),
    submittedAt: r.submitted_at,
  };
}

async function getQuizAttempts(quizId) {
  const res = await client.execute({
    sql: `SELECT qa.*, u.display_name FROM quiz_attempts qa
          JOIN users u ON u.key = qa.user_key
          WHERE qa.quiz_id = ? ORDER BY qa.score DESC`,
    args: [quizId],
  });
  return res.rows.map((r) => ({
    userKey: r.user_key,
    displayName: r.display_name,
    score: Number(r.score),
    totalPossible: Number(r.total_possible),
    submittedAt: r.submitted_at,
  }));
}

async function submitQuizAttempt({ quizId, userKey, answers }) {
  const questions = await getQuizQuestions(quizId);
  let score = 0;
  let totalPossible = 0;
  questions.forEach((q, i) => {
    totalPossible += q.points;
    if (answers[i] === q.correctIndex) score += q.points;
  });
  await client.execute({
    sql: `INSERT INTO quiz_attempts (id, quiz_id, user_key, score, total_possible, answers, submitted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [crypto.randomUUID(), quizId, userKey, score, totalPossible, JSON.stringify(answers), Date.now()],
  });
  const quiz = await getQuizMeta(quizId);
  if (score > 0) await addPoints(userKey, score, `Quiz: ${quiz.title}`);
  return { score, totalPossible };
}

async function deleteQuiz(id) {
  await client.execute({ sql: "DELETE FROM quiz_attempts WHERE quiz_id = ?", args: [id] });
  await client.execute({ sql: "DELETE FROM quiz_questions WHERE quiz_id = ?", args: [id] });
  await client.execute({ sql: "DELETE FROM quizzes WHERE id = ?", args: [id] });
}

async function setQuizOpen(id, isOpen) {
  await client.execute({ sql: "UPDATE quizzes SET is_open = ? WHERE id = ?", args: [isOpen ? 1 : 0, id] });
}

/* ---- predictions ---- */
async function createPrediction({ id, question, options, pointsValue, createdBy, createdAt }) {
  await client.execute({
    sql: `INSERT INTO predictions (id, question, options, points_value, status, created_by, created_at)
          VALUES (?, ?, ?, ?, 'open', ?, ?)`,
    args: [id, question, JSON.stringify(options), pointsValue, createdBy, createdAt],
  });
}

function rowToPrediction(row) {
  return {
    id: row.id,
    question: row.question,
    options: JSON.parse(row.options),
    pointsValue: Number(row.points_value),
    status: row.status,
    correctIndex: row.correct_index === null || row.correct_index === undefined ? null : Number(row.correct_index),
    createdBy: row.created_by,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

async function getPredictions() {
  const res = await client.execute("SELECT * FROM predictions ORDER BY created_at DESC");
  return res.rows.map(rowToPrediction);
}

async function getPrediction(id) {
  const res = await client.execute({ sql: "SELECT * FROM predictions WHERE id = ?", args: [id] });
  return res.rows.length ? rowToPrediction(res.rows[0]) : null;
}

async function getPredictionPick(predictionId, userKey) {
  const res = await client.execute({
    sql: "SELECT * FROM prediction_picks WHERE prediction_id = ? AND user_key = ?",
    args: [predictionId, userKey],
  });
  if (!res.rows.length) return null;
  return { choiceIndex: Number(res.rows[0].choice_index), submittedAt: res.rows[0].submitted_at };
}

async function getPredictionPickCounts(predictionId) {
  const res = await client.execute({
    sql: "SELECT choice_index, COUNT(*) as n FROM prediction_picks WHERE prediction_id = ? GROUP BY choice_index",
    args: [predictionId],
  });
  const counts = {};
  for (const r of res.rows) counts[r.choice_index] = Number(r.n);
  return counts;
}

async function submitPredictionPick(predictionId, userKey, choiceIndex) {
  await client.execute({
    sql: `INSERT INTO prediction_picks (id, prediction_id, user_key, choice_index, submitted_at) VALUES (?, ?, ?, ?, ?)`,
    args: [crypto.randomUUID(), predictionId, userKey, choiceIndex, Date.now()],
  });
}

async function setPredictionStatus(id, status) {
  await client.execute({ sql: "UPDATE predictions SET status = ? WHERE id = ?", args: [status, id] });
}

async function resolvePrediction(id, correctIndex) {
  const prediction = await getPrediction(id);
  if (!prediction) return null;
  await client.execute({
    sql: "UPDATE predictions SET status = 'resolved', correct_index = ?, resolved_at = ? WHERE id = ?",
    args: [correctIndex, Date.now(), id],
  });
  const res = await client.execute({
    sql: "SELECT user_key FROM prediction_picks WHERE prediction_id = ? AND choice_index = ?",
    args: [id, correctIndex],
  });
  for (const row of res.rows) {
    await addPoints(row.user_key, prediction.pointsValue, `Prediction: ${prediction.question}`);
  }
  return { winners: res.rows.length };
}

async function deletePrediction(id) {
  await client.execute({ sql: "DELETE FROM prediction_picks WHERE prediction_id = ?", args: [id] });
  await client.execute({ sql: "DELETE FROM predictions WHERE id = ?", args: [id] });
}

module.exports = {
  initDB,
  getUserByKey,
  getAllUsers,
  upsertUser,
  deleteUser,
  countAdmins,
  getMessages,
  addMessage,
  deleteMessage,
  getGames,
  addGame,
  deleteGame,
  addPoints,
  getPointsHistory,
  getTopUsers,
  getUserRank,
  createQuiz,
  getQuizzes,
  getQuizMeta,
  getQuizQuestions,
  getQuizAttempt,
  getQuizAttempts,
  submitQuizAttempt,
  deleteQuiz,
  setQuizOpen,
  createPrediction,
  getPredictions,
  getPrediction,
  getPredictionPick,
  getPredictionPickCounts,
  submitPredictionPick,
  setPredictionStatus,
  resolvePrediction,
  deletePrediction,
  STARTING_POINTS,
};
