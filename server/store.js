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
}

function rowToUser(row) {
  return {
    key: row.key,
    accountName: row.account_name,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    isAdmin: !!row.is_admin,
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
  await client.execute({
    sql: `
      INSERT INTO users (key, account_name, display_name, password_hash, is_admin, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        account_name = excluded.account_name,
        display_name = excluded.display_name,
        password_hash = excluded.password_hash,
        is_admin = excluded.is_admin
    `,
    args: [
      user.key,
      user.accountName,
      user.displayName,
      user.passwordHash,
      user.isAdmin ? 1 : 0,
      user.createdAt || Date.now(),
    ],
  });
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
};
