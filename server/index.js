const path = require("path");
const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");

const store = require("./store");

const PORT = process.env.PORT || 3001;
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-secret-before-deploying";
const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || "changeme123";
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || null; // set only if client is on a different origin in dev

const app = express();
const httpServer = http.createServer(app);

app.set("trust proxy", 1); // needed on Render/Railway/Heroku so secure cookies work behind their proxy

if (CLIENT_ORIGIN) {
  app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
}
app.use(express.json());

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 30, // 30 days
  },
});
app.use(sessionMiddleware);

function publicUser(u) {
  return {
    key: u.key,
    accountName: u.accountName,
    displayName: u.displayName,
    isAdmin: !!u.isAdmin,
    points: u.points,
  };
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Not signed in." });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Not signed in." });
  if (!req.session.user.isAdmin) return res.status(403).json({ error: "Admins only." });
  next();
}

// wrap async route handlers so thrown errors become 500s instead of hanging
function asyncRoute(fn) {
  return (req, res, next) => fn(req, res, next).catch(next);
}

/* ---------------- Auth routes ---------------- */
app.post("/api/register", asyncRoute(async (req, res) => {
  const { accountName, displayName, password } = req.body || {};
  const accTrim = (accountName || "").trim();
  const dispTrim = (displayName || "").trim();

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(accTrim)) {
    return res.status(400).json({ error: "Account name must be 3-20 characters: letters, numbers, underscore only." });
  }
  if (!dispTrim || dispTrim.length > 24) {
    return res.status(400).json({ error: "Display name is required (max 24 characters)." });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  const key = accTrim.toLowerCase();
  const existing = await store.getUserByKey(key);
  if (existing) return res.status(409).json({ error: "That account name is already taken." });

  const user = {
    key,
    accountName: accTrim,
    displayName: dispTrim,
    passwordHash: bcrypt.hashSync(password, bcrypt.genSaltSync(10)),
    isAdmin: false,
    points: store.STARTING_POINTS,
    createdAt: Date.now(),
  };
  await store.upsertUser(user);

  req.session.user = publicUser(user);
  res.json({ user: req.session.user });
}));

app.post("/api/login", asyncRoute(async (req, res) => {
  const { accountName, password } = req.body || {};
  const key = (accountName || "").trim().toLowerCase();
  const u = await store.getUserByKey(key);
  if (!u || !bcrypt.compareSync(password || "", u.passwordHash)) {
    return res.status(401).json({ error: "Incorrect account name or password." });
  }
  req.session.user = publicUser(u);
  res.json({ user: req.session.user });
}));

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/me", asyncRoute(async (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: "Not signed in." });
  // Refresh from the DB each time so points earned elsewhere show up on load/refresh
  const fresh = await store.getUserByKey(req.session.user.key);
  if (!fresh) { req.session.destroy(() => {}); return res.status(401).json({ error: "Not signed in." }); }
  req.session.user = publicUser(fresh);
  res.json({ user: req.session.user });
}));

app.put("/api/me", requireAuth, asyncRoute(async (req, res) => {
  const { displayName, currentPassword, newPassword } = req.body || {};
  const u = await store.getUserByKey(req.session.user.key);
  if (!u) return res.status(404).json({ error: "Account not found." });

  if (newPassword) {
    if (!currentPassword || !bcrypt.compareSync(currentPassword, u.passwordHash)) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }
    if (newPassword.length < 6) return res.status(400).json({ error: "New password must be at least 6 characters." });
    u.passwordHash = bcrypt.hashSync(newPassword, bcrypt.genSaltSync(10));
  }
  const dispTrim = (displayName || "").trim();
  if (dispTrim && dispTrim.length <= 24) u.displayName = dispTrim;

  await store.upsertUser(u);
  req.session.user = publicUser(u);
  res.json({ user: req.session.user });
}));

/* ---------------- Admin: user management ---------------- */
app.get("/api/users", requireAdmin, asyncRoute(async (req, res) => {
  const users = await store.getAllUsers();
  res.json({ users: Object.fromEntries(Object.entries(users).map(([k, u]) => [k, publicUser(u)])) });
}));

app.patch("/api/users/:key", requireAdmin, asyncRoute(async (req, res) => {
  const target = await store.getUserByKey(req.params.key);
  if (!target) return res.status(404).json({ error: "User not found." });
  const adminCount = await store.countAdmins();
  if (target.isAdmin && adminCount <= 1) {
    return res.status(400).json({ error: "Can't remove the last remaining admin." });
  }
  target.isAdmin = !target.isAdmin;
  await store.upsertUser(target);
  res.json({ user: publicUser(target) });
}));

app.delete("/api/users/:key", requireAdmin, asyncRoute(async (req, res) => {
  if (req.params.key === req.session.user.key) {
    return res.status(400).json({ error: "You can't delete your own account here." });
  }
  await store.deleteUser(req.params.key);
  res.json({ ok: true });
}));

/* ---------------- Chat (REST for history, Socket.io for live) ---------------- */
app.get("/api/messages", requireAuth, asyncRoute(async (req, res) => {
  res.json({ messages: await store.getMessages() });
}));

/* ---------------- Arcade games ---------------- */
app.get("/api/games", requireAuth, asyncRoute(async (req, res) => {
  res.json({ games: await store.getGames() });
}));

app.post("/api/games", requireAdmin, asyncRoute(async (req, res) => {
  const { title, url } = req.body || {};
  const t = (title || "").trim();
  let u = (url || "").trim();
  if (!t || !u) return res.status(400).json({ error: "Enter both a title and a link." });
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  try { new URL(u); } catch { return res.status(400).json({ error: "That doesn't look like a valid link." }); }

  const game = { id: crypto.randomUUID(), title: t, url: u, addedBy: req.session.user.displayName, ts: Date.now() };
  await store.addGame(game);
  io.emit("games:new", game);
  res.json({ game });
}));

app.delete("/api/games/:id", requireAdmin, asyncRoute(async (req, res) => {
  await store.deleteGame(req.params.id);
  io.emit("games:deleted", req.params.id);
  res.json({ ok: true });
}));

/* ---------------- Points & leaderboard ---------------- */
app.get("/api/leaderboard", requireAuth, asyncRoute(async (req, res) => {
  const top = await store.getTopUsers(10);
  const inTop = top.some((u) => u.key === req.session.user.key);
  const you = inTop ? null : { key: req.session.user.key, rank: await store.getUserRank(req.session.user.key), points: req.session.user.points };
  res.json({ top, you });
}));

app.get("/api/points/history", requireAuth, asyncRoute(async (req, res) => {
  res.json({ history: await store.getPointsHistory(req.session.user.key) });
}));

app.post("/api/admin/points", requireAdmin, asyncRoute(async (req, res) => {
  const { userKey, delta, reason } = req.body || {};
  const target = await store.getUserByKey(userKey);
  if (!target) return res.status(404).json({ error: "User not found." });
  const amount = Number(delta);
  if (!Number.isFinite(amount) || amount === 0) return res.status(400).json({ error: "Enter a non-zero point amount." });
  const newPoints = await store.addPoints(userKey, amount, (reason || "").trim() || "Admin adjustment");
  io.emit("points:changed");
  res.json({ points: newPoints });
}));

/* ---------------- Quizzes ---------------- */
app.get("/api/quizzes", requireAuth, asyncRoute(async (req, res) => {
  const quizzes = await store.getQuizzes();
  const out = [];
  for (const q of quizzes) {
    const attempt = await store.getQuizAttempt(q.id, req.session.user.key);
    out.push({ ...q, attempted: !!attempt, myScore: attempt ? attempt.score : null });
  }
  res.json({ quizzes: out });
}));

app.get("/api/quizzes/:id", requireAuth, asyncRoute(async (req, res) => {
  const quiz = await store.getQuizMeta(req.params.id);
  if (!quiz) return res.status(404).json({ error: "Quiz not found." });
  const questions = await store.getQuizQuestions(req.params.id);
  const attempt = await store.getQuizAttempt(req.params.id, req.session.user.key);

  if (attempt || req.session.user.isAdmin) {
    // already taken (or admin previewing) — safe to reveal correct answers
    res.json({
      quiz,
      questions: questions.map((q) => ({ id: q.id, question: q.question, options: q.options, correctIndex: q.correctIndex, points: q.points })),
      attempt,
    });
  } else {
    // not yet taken — hide the correct answers
    res.json({
      quiz,
      questions: questions.map((q) => ({ id: q.id, question: q.question, options: q.options, points: q.points })),
      attempt: null,
    });
  }
}));

app.post("/api/quizzes", requireAdmin, asyncRoute(async (req, res) => {
  const { title, description, questions } = req.body || {};
  const titleTrim = (title || "").trim();
  if (!titleTrim) return res.status(400).json({ error: "Give the quiz a title." });
  if (!Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: "Add at least one question." });
  }
  for (const q of questions) {
    if (!q.question || !q.question.trim()) return res.status(400).json({ error: "Every question needs text." });
    if (!Array.isArray(q.options) || q.options.filter((o) => o && o.trim()).length < 2) {
      return res.status(400).json({ error: "Every question needs at least 2 options." });
    }
    if (typeof q.correctIndex !== "number" || q.correctIndex < 0 || q.correctIndex >= q.options.length) {
      return res.status(400).json({ error: "Pick a valid correct answer for every question." });
    }
  }
  const id = crypto.randomUUID();
  await store.createQuiz({
    id,
    title: titleTrim,
    description: (description || "").trim(),
    createdBy: req.session.user.displayName,
    createdAt: Date.now(),
    questions: questions.map((q) => ({
      question: q.question.trim(),
      options: q.options.map((o) => o.trim()),
      correctIndex: q.correctIndex,
      points: Number(q.points) > 0 ? Number(q.points) : 50,
    })),
  });
  io.emit("quizzes:changed");
  res.json({ id });
}));

app.post("/api/quizzes/:id/submit", requireAuth, asyncRoute(async (req, res) => {
  const quiz = await store.getQuizMeta(req.params.id);
  if (!quiz || !quiz.isOpen) return res.status(404).json({ error: "This quiz isn't available." });
  const existing = await store.getQuizAttempt(req.params.id, req.session.user.key);
  if (existing) return res.status(409).json({ error: "You've already completed this quiz." });

  const { answers } = req.body || {};
  const questions = await store.getQuizQuestions(req.params.id);
  if (!Array.isArray(answers) || answers.length !== questions.length) {
    return res.status(400).json({ error: "Answer every question before submitting." });
  }

  const result = await store.submitQuizAttempt({ quizId: req.params.id, userKey: req.session.user.key, answers });
  const fresh = await store.getUserByKey(req.session.user.key);
  req.session.user = publicUser(fresh);
  io.emit("points:changed");
  res.json({ ...result, correctAnswers: questions.map((q) => q.correctIndex) });
}));

app.get("/api/quizzes/:id/attempts", requireAdmin, asyncRoute(async (req, res) => {
  res.json({ attempts: await store.getQuizAttempts(req.params.id) });
}));

app.patch("/api/quizzes/:id", requireAdmin, asyncRoute(async (req, res) => {
  const { isOpen } = req.body || {};
  await store.setQuizOpen(req.params.id, !!isOpen);
  io.emit("quizzes:changed");
  res.json({ ok: true });
}));

app.delete("/api/quizzes/:id", requireAdmin, asyncRoute(async (req, res) => {
  await store.deleteQuiz(req.params.id);
  io.emit("quizzes:changed");
  res.json({ ok: true });
}));

/* ---------------- Prediction league ---------------- */
app.get("/api/predictions", requireAuth, asyncRoute(async (req, res) => {
  const predictions = await store.getPredictions();
  const out = [];
  for (const p of predictions) {
    const pick = await store.getPredictionPick(p.id, req.session.user.key);
    const counts = p.status === "resolved" ? await store.getPredictionPickCounts(p.id) : null;
    out.push({ ...p, myPick: pick ? pick.choiceIndex : null, counts });
  }
  res.json({ predictions: out });
}));

app.post("/api/predictions", requireAdmin, asyncRoute(async (req, res) => {
  const { question, options, pointsValue } = req.body || {};
  const qTrim = (question || "").trim();
  const cleanOptions = Array.isArray(options) ? options.map((o) => (o || "").trim()).filter(Boolean) : [];
  if (!qTrim) return res.status(400).json({ error: "Enter a question." });
  if (cleanOptions.length < 2) return res.status(400).json({ error: "Add at least 2 possible outcomes." });
  const points = Number(pointsValue) > 0 ? Number(pointsValue) : 100;

  const id = crypto.randomUUID();
  await store.createPrediction({ id, question: qTrim, options: cleanOptions, pointsValue: points, createdBy: req.session.user.displayName, createdAt: Date.now() });
  io.emit("predictions:changed");
  res.json({ id });
}));

app.post("/api/predictions/:id/pick", requireAuth, asyncRoute(async (req, res) => {
  const prediction = await store.getPrediction(req.params.id);
  if (!prediction || prediction.status !== "open") return res.status(400).json({ error: "Predictions are closed for this one." });
  const existing = await store.getPredictionPick(req.params.id, req.session.user.key);
  if (existing) return res.status(409).json({ error: "You've already made your pick." });

  const { choiceIndex } = req.body || {};
  if (typeof choiceIndex !== "number" || choiceIndex < 0 || choiceIndex >= prediction.options.length) {
    return res.status(400).json({ error: "Pick a valid option." });
  }
  await store.submitPredictionPick(req.params.id, req.session.user.key, choiceIndex);
  io.emit("predictions:changed");
  res.json({ ok: true });
}));

app.patch("/api/predictions/:id/lock", requireAdmin, asyncRoute(async (req, res) => {
  await store.setPredictionStatus(req.params.id, "locked");
  io.emit("predictions:changed");
  res.json({ ok: true });
}));

app.patch("/api/predictions/:id/resolve", requireAdmin, asyncRoute(async (req, res) => {
  const { correctIndex } = req.body || {};
  const prediction = await store.getPrediction(req.params.id);
  if (!prediction) return res.status(404).json({ error: "Prediction not found." });
  if (typeof correctIndex !== "number" || correctIndex < 0 || correctIndex >= prediction.options.length) {
    return res.status(400).json({ error: "Pick a valid outcome." });
  }
  const result = await store.resolvePrediction(req.params.id, correctIndex);
  io.emit("predictions:changed");
  io.emit("points:changed");
  res.json(result);
}));

app.delete("/api/predictions/:id", requireAdmin, asyncRoute(async (req, res) => {
  await store.deletePrediction(req.params.id);
  io.emit("predictions:changed");
  res.json({ ok: true });
}));

/* ---------------- Serve the built client in production ---------------- */
const clientDist = path.join(__dirname, "..", "client", "dist");
app.use(express.static(clientDist));
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(clientDist, "index.html"));
});

/* ---------------- Socket.io: live chat ---------------- */
const io = new Server(httpServer, {
  cors: CLIENT_ORIGIN ? { origin: CLIENT_ORIGIN, credentials: true } : undefined,
});

// Share the express session with socket.io so we know who's connected
io.engine.use(sessionMiddleware);

io.use((socket, next) => {
  const sessUser = socket.request.session && socket.request.session.user;
  if (!sessUser) return next(new Error("unauthorized"));
  socket.user = sessUser;
  next();
});

io.on("connection", (socket) => {
  socket.on("chat:send", async (text) => {
    try {
      if (typeof text !== "string") return;
      const trimmed = text.trim().slice(0, 800);
      if (!trimmed) return;
      const message = {
        id: crypto.randomUUID(),
        accountName: socket.user.accountName,
        displayName: socket.user.displayName,
        isAdmin: socket.user.isAdmin,
        text: trimmed,
        ts: Date.now(),
      };
      await store.addMessage(message);
      io.emit("chat:new", message);
    } catch (e) {
      console.error("chat:send failed", e);
    }
  });

  socket.on("chat:delete", async (id) => {
    try {
      if (!socket.user.isAdmin) return;
      await store.deleteMessage(id);
      io.emit("chat:deleted", id);
    } catch (e) {
      console.error("chat:delete failed", e);
    }
  });
});

async function start() {
  await store.initDB();

  const admin = await store.getUserByKey("admin");
  if (!admin) {
    await store.upsertUser({
      key: "admin",
      accountName: "admin",
      displayName: "Admin",
      passwordHash: bcrypt.hashSync(DEFAULT_ADMIN_PASSWORD, bcrypt.genSaltSync(10)),
      isAdmin: true,
      createdAt: Date.now(),
    });
    console.log(`Created default admin account -> account name: admin | password: ${DEFAULT_ADMIN_PASSWORD}`);
  }

  httpServer.listen(PORT, () => {
    console.log(`Class Hub server running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
