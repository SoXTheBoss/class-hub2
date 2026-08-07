import { useState, useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  let data = {};
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

/* ---------------------------------------------------------------
   Auth screen (login / register)
--------------------------------------------------------------- */
function AuthScreen({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [accountName, setAccountName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user } = await api("/login", { method: "POST", body: JSON.stringify({ accountName, password }) });
      onLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError("");
    if (password !== confirm) { setError("Passwords don't match."); return; }
    setBusy(true);
    try {
      const { user } = await api("/register", { method: "POST", body: JSON.stringify({ accountName, displayName, password }) });
      onLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ch-auth-wrap">
      <div className="ch-auth-card">
        <div className="ch-auth-eyebrow">CLASS HUB · ID REQUIRED</div>
        <h1 className="ch-auth-title">{mode === "login" ? "Welcome back" : "Create your pass"}</h1>
        <p className="ch-auth-sub">
          {mode === "login"
            ? "Sign in with your account name and password."
            : "Pick an account name and a display name — the display name is what shows up in chat."}
        </p>

        {error && <div className="ch-error">{error}</div>}

        {mode === "login" ? (
          <form onSubmit={handleLogin}>
            <div className="ch-field">
              <label>Account name</label>
              <input value={accountName} onChange={(e) => setAccountName(e.target.value)} autoComplete="username" />
            </div>
            <div className="ch-field">
              <label>Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <button className="ch-btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        ) : (
          <form onSubmit={handleRegister}>
            <div className="ch-field">
              <label>Account name</label>
              <input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="e.g. jsmith22" />
            </div>
            <div className="ch-field">
              <label>Display name</label>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Jamie S." />
            </div>
            <div className="ch-field">
              <label>Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="ch-field">
              <label>Confirm password</label>
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <button className="ch-btn-primary" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
          </form>
        )}

        <div className="ch-switch-row">
          {mode === "login" ? (
            <>New here? <button className="ch-link-btn" onClick={() => { setMode("register"); setError(""); }}>Create an account</button></>
          ) : (
            <>Already have a pass? <button className="ch-link-btn" onClick={() => { setMode("login"); setError(""); }}>Sign in</button></>
          )}
        </div>

        {mode === "login" && (
          <div className="ch-hint">
            First time setting this up? An admin account already exists — account name <strong>admin</strong>, with the password set on the server (see README). Sign in and change it from Settings right away.
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   Settings modal
--------------------------------------------------------------- */
function SettingsModal({ user, onClose, onUpdated }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSave(e) {
    e.preventDefault();
    setError(""); setSuccess(""); setBusy(true);
    try {
      const { user: updated } = await api("/me", {
        method: "PUT",
        body: JSON.stringify({ displayName, currentPassword, newPassword }),
      });
      onUpdated(updated);
      setSuccess("Saved.");
      setCurrentPassword(""); setNewPassword("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ch-settings-overlay" onClick={onClose}>
      <div className="ch-settings-card" onClick={(e) => e.stopPropagation()}>
        <button className="ch-settings-close" onClick={onClose}>✕</button>
        <h3>Account settings</h3>
        {error && <div className="ch-error">{error}</div>}
        {success && <div className="ch-success">{success}</div>}
        <form onSubmit={handleSave}>
          <div className="ch-field">
            <label>Display name</label>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <div className="ch-field">
            <label>Current password</label>
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="required to change password" />
          </div>
          <div className="ch-field">
            <label>New password (optional)</label>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="leave blank to keep current" />
          </div>
          <button className="ch-btn-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   Chat tab
--------------------------------------------------------------- */
function ChatTab({ user, socket }) {
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState("");
  const scrollRef = useRef(null);
  const bottomStuck = useRef(true);

  useEffect(() => {
    api("/messages").then(({ messages }) => setMessages(messages)).catch(() => setMessages([]));
  }, []);

  useEffect(() => {
    if (!socket) return;
    function onNew(m) {
      bottomStuck.current = true;
      setMessages((prev) => (prev ? [...prev, m].slice(-200) : [m]));
    }
    function onDeleted(id) {
      setMessages((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
    }
    socket.on("chat:new", onNew);
    socket.on("chat:deleted", onDeleted);
    return () => {
      socket.off("chat:new", onNew);
      socket.off("chat:deleted", onDeleted);
    };
  }, [socket]);

  useEffect(() => {
    if (bottomStuck.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    bottomStuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  function send(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !socket) return;
    socket.emit("chat:send", trimmed);
    setText("");
  }

  function del(id) {
    socket && socket.emit("chat:delete", id);
  }

  return (
    <div className="ch-panel">
      <div className="ch-chat-scroll" ref={scrollRef} onScroll={handleScroll}>
        {messages === null ? (
          <div className="ch-empty">Loading chat…</div>
        ) : messages.length === 0 ? (
          <div className="ch-empty">No messages yet — say hi to the class.</div>
        ) : (
          messages.map((m) => (
            <div className="ch-msg" key={m.id}>
              <div className="ch-msg-head">
                <span className={"ch-msg-name" + (m.isAdmin ? " is-admin" : "")}>{m.displayName}</span>
                {m.isAdmin && <span className="ch-badge-tag">ADMIN</span>}
                <span className="ch-msg-time">{timeAgo(m.ts)}</span>
              </div>
              <div className="ch-msg-body-row">
                <div className="ch-msg-body">{m.text}</div>
                {user.isAdmin && (
                  <button className="ch-msg-del" title="Delete message" onClick={() => del(m.id)}>🗑</button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
      <form className="ch-chat-input-row" onSubmit={send}>
        <input
          className="ch-chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Say something to the class…"
          maxLength={800}
        />
        <button className="ch-send-btn" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------
   Arcade tab
--------------------------------------------------------------- */
function ArcadeTab({ user, socket }) {
  const [games, setGames] = useState(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [playing, setPlaying] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/games").then(({ games }) => setGames(games)).catch(() => setGames([]));
  }, []);

  useEffect(() => {
    if (!socket) return;
    function onNew(g) { setGames((prev) => (prev ? [...prev, g] : [g])); }
    function onDeleted(id) { setGames((prev) => (prev ? prev.filter((g) => g.id !== id) : prev)); }
    socket.on("games:new", onNew);
    socket.on("games:deleted", onDeleted);
    return () => {
      socket.off("games:new", onNew);
      socket.off("games:deleted", onDeleted);
    };
  }, [socket]);

  async function addGame(e) {
    e.preventDefault();
    setError("");
    try {
      await api("/games", { method: "POST", body: JSON.stringify({ title, url }) });
      setTitle(""); setUrl("");
    } catch (err) {
      setError(err.message);
    }
  }

  async function delGame(id) {
    try { await api(`/games/${id}`, { method: "DELETE" }); } catch { /* ignore */ }
  }

  return (
    <div className="ch-panel">
      {user.isAdmin && (
        <form className="ch-add-game-bar" onSubmit={addGame}>
          <input className="title" placeholder="Game title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="url" placeholder="Game link (e.g. https://...)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="submit">+ Add game</button>
          {error && <div className="ch-error" style={{ width: "100%" }}>{error}</div>}
        </form>
      )}

      {games === null ? (
        <div className="ch-empty">Loading arcade…</div>
      ) : games.length === 0 ? (
        <div className="ch-empty">
          {user.isAdmin ? "No games yet — add a link above to get started." : "No games have been added yet. Check back soon."}
        </div>
      ) : (
        <div className="ch-arcade-grid">
          {games.map((g) => (
            <div className="ch-cabinet" key={g.id}>
              <div className="ch-cabinet-lights"><span /><span /><span /></div>
              <div className="ch-cabinet-title">{g.title}</div>
              <div className="ch-cabinet-meta">added by {g.addedBy}</div>
              <div className="ch-cabinet-actions">
                <button className="ch-play-btn" onClick={() => setPlaying(g)}>▶ Play</button>
                {user.isAdmin && (
                  <button className="ch-del-icon" title="Remove game" onClick={() => delGame(g.id)}>✕</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {playing && (
        <div className="ch-modal-overlay" onClick={() => setPlaying(null)}>
          <div className="ch-modal-frame" onClick={(e) => e.stopPropagation()}>
            <div className="ch-modal-topbar">
              <span>{playing.title} — if it doesn't load, <a href={playing.url} target="_blank" rel="noreferrer">open it in a new tab</a> instead</span>
              <button className="ch-modal-close" onClick={() => setPlaying(null)}>✕</button>
            </div>
            <iframe src={playing.url} title={playing.title} allow="fullscreen; autoplay; gamepad" />
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------
   Leaderboard tab
--------------------------------------------------------------- */
function LeaderboardTab({ user, socket }) {
  const [data, setData] = useState(null);

  const refresh = useCallback(() => {
    api("/leaderboard").then(setData).catch(() => setData({ top: [], you: null }));
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!socket) return;
    socket.on("points:changed", refresh);
    return () => socket.off("points:changed", refresh);
  }, [socket, refresh]);

  const medal = (i) => (i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null);

  return (
    <div className="ch-panel">
      <div className="ch-admin-section">
        <h3>Top 10</h3>
        {data === null ? (
          <div className="ch-empty">Loading leaderboard…</div>
        ) : data.top.length === 0 ? (
          <div className="ch-empty">No one's on the board yet.</div>
        ) : (
          <>
            {data.top.map((u, i) => (
              <div className={"ch-lb-row" + (u.key === user.key ? " ch-lb-you" : "")} key={u.key}>
                <span className="ch-lb-rank">{medal(i) || `#${i + 1}`}</span>
                <span className="ch-lb-name">{u.displayName}</span>
                <span className="ch-lb-points">{u.points} pts</span>
              </div>
            ))}
            {data.you && (
              <div className="ch-lb-row ch-lb-you ch-lb-outside">
                <span className="ch-lb-rank">#{data.you.rank}</span>
                <span className="ch-lb-name">You</span>
                <span className="ch-lb-points">{data.you.points} pts</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   Quizzes tab
--------------------------------------------------------------- */
function QuizBuilder({ onCreated, onCancel }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState([{ question: "", options: ["", ""], correctIndex: 0, points: 50 }]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function updateQuestion(i, patch) {
    setQuestions((qs) => qs.map((q, idx) => (idx === i ? { ...q, ...patch } : q)));
  }
  function updateOption(qi, oi, value) {
    setQuestions((qs) => qs.map((q, idx) => (idx === qi ? { ...q, options: q.options.map((o, j) => (j === oi ? value : o)) } : q)));
  }
  function addOption(qi) {
    setQuestions((qs) => qs.map((q, idx) => (idx === qi && q.options.length < 5 ? { ...q, options: [...q.options, ""] } : q)));
  }
  function removeOption(qi, oi) {
    setQuestions((qs) => qs.map((q, idx) => {
      if (idx !== qi || q.options.length <= 2) return q;
      const options = q.options.filter((_, j) => j !== oi);
      const correctIndex = q.correctIndex >= options.length ? 0 : q.correctIndex;
      return { ...q, options, correctIndex };
    }));
  }
  function addQuestion() {
    setQuestions((qs) => [...qs, { question: "", options: ["", ""], correctIndex: 0, points: 50 }]);
  }
  function removeQuestion(i) {
    setQuestions((qs) => (qs.length > 1 ? qs.filter((_, idx) => idx !== i) : qs));
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/quizzes", { method: "POST", body: JSON.stringify({ title, description, questions }) });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ch-builder" onSubmit={submit}>
      {error && <div className="ch-error">{error}</div>}
      <div className="ch-field">
        <label>Quiz title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Science Trivia" />
      </div>
      <div className="ch-field">
        <label>Description (optional)</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="A quick one about the water cycle" />
      </div>

      {questions.map((q, qi) => (
        <div className="ch-question-block" key={qi}>
          <div className="ch-question-block-head">
            <span>Question {qi + 1}</span>
            {questions.length > 1 && <button type="button" className="ch-mini-btn danger" onClick={() => removeQuestion(qi)}>Remove</button>}
          </div>
          <div className="ch-field">
            <input value={q.question} onChange={(e) => updateQuestion(qi, { question: e.target.value })} placeholder="Question text" />
          </div>
          {q.options.map((opt, oi) => (
            <div className="ch-option-row" key={oi}>
              <input
                type="radio"
                name={`correct-${qi}`}
                checked={q.correctIndex === oi}
                onChange={() => updateQuestion(qi, { correctIndex: oi })}
              />
              <input value={opt} onChange={(e) => updateOption(qi, oi, e.target.value)} placeholder={`Option ${oi + 1}`} />
              {q.options.length > 2 && (
                <button type="button" className="ch-mini-btn" onClick={() => removeOption(qi, oi)}>✕</button>
              )}
            </div>
          ))}
          <div className="ch-builder-row">
            {q.options.length < 5 && <button type="button" className="ch-mini-btn" onClick={() => addOption(qi)}>+ Option</button>}
            <label className="ch-points-input-label">
              Points:
              <input
                type="number"
                min="1"
                className="ch-points-input"
                value={q.points}
                onChange={(e) => updateQuestion(qi, { points: Number(e.target.value) })}
              />
            </label>
          </div>
        </div>
      ))}

      <div className="ch-builder-row">
        <button type="button" className="ch-mini-btn" onClick={addQuestion}>+ Add question</button>
      </div>
      <div className="ch-builder-row">
        <button className="ch-btn-primary" disabled={busy} style={{ width: "auto", padding: "10px 22px" }}>
          {busy ? "Creating…" : "Create quiz"}
        </button>
        <button type="button" className="ch-mini-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function QuizTaker({ quizId, onDone }) {
  const [data, setData] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/quizzes/${quizId}`).then((d) => {
      setData(d);
      if (d.attempt) {
        setResult({ score: d.attempt.score, totalPossible: d.attempt.totalPossible, correctAnswers: d.questions.map((q) => q.correctIndex) });
        setAnswers(d.attempt.answers);
      } else {
        setAnswers(new Array(d.questions.length).fill(null));
      }
    }).catch((err) => setError(err.message));
  }, [quizId]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (answers.some((a) => a === null)) { setError("Answer every question first."); return; }
    setBusy(true);
    try {
      const res = await api(`/quizzes/${quizId}/submit`, { method: "POST", body: JSON.stringify({ answers }) });
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className="ch-panel"><div className="ch-error" style={{ margin: 16 }}>{error}</div></div>;
  if (!data) return <div className="ch-panel"><div className="ch-empty">Loading quiz…</div></div>;

  return (
    <div className="ch-panel">
      <div className="ch-admin-section">
        <button className="ch-mini-btn" onClick={onDone} style={{ marginBottom: 14 }}>← Back to quizzes</button>
        <h3 style={{ fontSize: 16, color: "var(--text)", textTransform: "none", letterSpacing: 0 }}>{data.quiz.title}</h3>
        {data.quiz.description && <p style={{ color: "var(--text-dim)", fontSize: 13, marginTop: -6 }}>{data.quiz.description}</p>}

        {result && (
          <div className="ch-quiz-result">
            You scored <strong>{result.score}</strong> / {result.totalPossible} points
          </div>
        )}
        {error && <div className="ch-error">{error}</div>}

        <form onSubmit={submit}>
          {data.questions.map((q, qi) => (
            <div className="ch-question-block" key={q.id}>
              <div className="ch-question-block-head"><span>{qi + 1}. {q.question}</span><span className="ch-role-pill">{q.points} pts</span></div>
              {q.options.map((opt, oi) => {
                const isChosen = answers[qi] === oi;
                const showResult = !!result;
                const isCorrect = showResult && result.correctAnswers[qi] === oi;
                const isWrongChoice = showResult && isChosen && !isCorrect;
                return (
                  <button
                    type="button"
                    key={oi}
                    className={
                      "ch-quiz-option" +
                      (isChosen ? " chosen" : "") +
                      (isCorrect ? " correct" : "") +
                      (isWrongChoice ? " wrong" : "")
                    }
                    disabled={!!result}
                    onClick={() => setAnswers((a) => a.map((v, i) => (i === qi ? oi : v)))}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          ))}
          {!result && (
            <button className="ch-btn-primary" disabled={busy} style={{ marginTop: 8 }}>
              {busy ? "Submitting…" : "Submit answers"}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function QuizzesTab({ user, socket }) {
  const [quizzes, setQuizzes] = useState(null);
  const [building, setBuilding] = useState(false);
  const [taking, setTaking] = useState(null);

  const refresh = useCallback(() => {
    api("/quizzes").then(({ quizzes }) => setQuizzes(quizzes)).catch(() => setQuizzes([]));
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!socket) return;
    socket.on("quizzes:changed", refresh);
    return () => socket.off("quizzes:changed", refresh);
  }, [socket, refresh]);

  async function delQuiz(id) {
    try { await api(`/quizzes/${id}`, { method: "DELETE" }); } catch { /* ignore */ }
  }
  async function toggleOpen(q) {
    try { await api(`/quizzes/${q.id}`, { method: "PATCH", body: JSON.stringify({ isOpen: !q.isOpen }) }); } catch { /* ignore */ }
  }

  if (taking) return <QuizTaker quizId={taking} onDone={() => { setTaking(null); refresh(); }} />;

  return (
    <div className="ch-panel">
      {user.isAdmin && (
        <div className="ch-admin-section" style={{ borderBottom: "1px solid var(--border)" }}>
          {building ? (
            <QuizBuilder onCreated={() => { setBuilding(false); refresh(); }} onCancel={() => setBuilding(false)} />
          ) : (
            <button className="ch-mini-btn" onClick={() => setBuilding(true)}>+ Create quiz</button>
          )}
        </div>
      )}
      <div className="ch-admin-section">
        {quizzes === null ? (
          <div className="ch-empty">Loading quizzes…</div>
        ) : quizzes.length === 0 ? (
          <div className="ch-empty">{user.isAdmin ? "No quizzes yet — create one above." : "No quizzes yet. Check back soon."}</div>
        ) : (
          quizzes.map((q) => (
            <div className="ch-user-row" key={q.id}>
              <div className="ch-user-left">
                <span className="ch-user-display">{q.title}</span>
                <span className="ch-user-account">{q.questionCount} question{q.questionCount === 1 ? "" : "s"} · {q.totalPoints} pts total{!q.isOpen ? " · closed" : ""}</span>
              </div>
              {q.attempted && <span className="ch-role-pill">Scored {q.myScore}</span>}
              <div className="ch-user-actions">
                {(q.isOpen || q.attempted || user.isAdmin) && (
                  <button className="ch-mini-btn" onClick={() => setTaking(q.id)}>
                    {q.attempted ? "Review" : "Take quiz"}
                  </button>
                )}
                {user.isAdmin && (
                  <>
                    <button className="ch-mini-btn" onClick={() => toggleOpen(q)}>{q.isOpen ? "Close" : "Reopen"}</button>
                    <button className="ch-mini-btn danger" onClick={() => delQuiz(q.id)}>Delete</button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   Predictions tab
--------------------------------------------------------------- */
function PredictionBuilder({ onCreated, onCancel }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [pointsValue, setPointsValue] = useState(100);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function updateOption(i, v) { setOptions((o) => o.map((x, idx) => (idx === i ? v : x))); }
  function addOption() { if (options.length < 6) setOptions((o) => [...o, ""]); }
  function removeOption(i) { if (options.length > 2) setOptions((o) => o.filter((_, idx) => idx !== i)); }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/predictions", { method: "POST", body: JSON.stringify({ question, options, pointsValue }) });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ch-builder" onSubmit={submit}>
      {error && <div className="ch-error">{error}</div>}
      <div className="ch-field">
        <label>Question</label>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Who wins Friday's game?" />
      </div>
      {options.map((opt, i) => (
        <div className="ch-option-row" key={i}>
          <input value={opt} onChange={(e) => updateOption(i, e.target.value)} placeholder={`Outcome ${i + 1}`} />
          {options.length > 2 && <button type="button" className="ch-mini-btn" onClick={() => removeOption(i)}>✕</button>}
        </div>
      ))}
      <div className="ch-builder-row">
        {options.length < 6 && <button type="button" className="ch-mini-btn" onClick={addOption}>+ Outcome</button>}
        <label className="ch-points-input-label">
          Points for a correct pick:
          <input type="number" min="1" className="ch-points-input" value={pointsValue} onChange={(e) => setPointsValue(Number(e.target.value))} />
        </label>
      </div>
      <div className="ch-builder-row">
        <button className="ch-btn-primary" disabled={busy} style={{ width: "auto", padding: "10px 22px" }}>
          {busy ? "Creating…" : "Create prediction"}
        </button>
        <button type="button" className="ch-mini-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PredictionCard({ prediction, user, onChanged }) {
  const [error, setError] = useState("");
  const [resolveChoice, setResolveChoice] = useState("");

  async function pick(i) {
    setError("");
    try {
      await api(`/predictions/${prediction.id}/pick`, { method: "POST", body: JSON.stringify({ choiceIndex: i }) });
      onChanged();
    } catch (err) { setError(err.message); }
  }
  async function lock() {
    try { await api(`/predictions/${prediction.id}/lock`, { method: "PATCH" }); onChanged(); } catch { /* ignore */ }
  }
  async function resolve() {
    if (resolveChoice === "") return;
    try {
      await api(`/predictions/${prediction.id}/resolve`, { method: "PATCH", body: JSON.stringify({ correctIndex: Number(resolveChoice) }) });
      onChanged();
    } catch (err) { setError(err.message); }
  }
  async function del() {
    try { await api(`/predictions/${prediction.id}`, { method: "DELETE" }); onChanged(); } catch { /* ignore */ }
  }

  const totalPicks = prediction.counts ? Object.values(prediction.counts).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="ch-pred-card">
      <div className="ch-pred-head">
        <span className="ch-pred-question">{prediction.question}</span>
        <span className={"ch-pred-status " + prediction.status}>{prediction.status}</span>
      </div>
      <div className="ch-pred-meta">{prediction.pointsValue} pts for a correct pick · by {prediction.createdBy}</div>
      {error && <div className="ch-error">{error}</div>}

      <div className="ch-pred-options">
        {prediction.options.map((opt, i) => {
          const isMine = prediction.myPick === i;
          const isCorrect = prediction.status === "resolved" && prediction.correctIndex === i;
          const pct = prediction.counts && totalPicks > 0 ? Math.round(((prediction.counts[i] || 0) / totalPicks) * 100) : null;
          return (
            <button
              key={i}
              className={"ch-pred-option" + (isMine ? " mine" : "") + (isCorrect ? " correct" : "")}
              disabled={prediction.status !== "open" || prediction.myPick !== null}
              onClick={() => pick(i)}
            >
              <span>{opt}{isMine ? " (your pick)" : ""}</span>
              {pct !== null && <span className="ch-pred-pct">{pct}%</span>}
            </button>
          );
        })}
      </div>

      {user.isAdmin && (
        <div className="ch-builder-row" style={{ marginTop: 12 }}>
          {prediction.status === "open" && <button className="ch-mini-btn" onClick={lock}>Lock picks</button>}
          {prediction.status !== "resolved" && (
            <>
              <select className="ch-select" value={resolveChoice} onChange={(e) => setResolveChoice(e.target.value)}>
                <option value="">Resolve as…</option>
                {prediction.options.map((opt, i) => <option value={i} key={i}>{opt}</option>)}
              </select>
              <button className="ch-mini-btn" onClick={resolve}>Resolve</button>
            </>
          )}
          <button className="ch-mini-btn danger" onClick={del}>Delete</button>
        </div>
      )}
    </div>
  );
}

function PredictionsTab({ user, socket }) {
  const [predictions, setPredictions] = useState(null);
  const [building, setBuilding] = useState(false);

  const refresh = useCallback(() => {
    api("/predictions").then(({ predictions }) => setPredictions(predictions)).catch(() => setPredictions([]));
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!socket) return;
    socket.on("predictions:changed", refresh);
    return () => socket.off("predictions:changed", refresh);
  }, [socket, refresh]);

  return (
    <div className="ch-panel">
      {user.isAdmin && (
        <div className="ch-admin-section" style={{ borderBottom: "1px solid var(--border)" }}>
          {building ? (
            <PredictionBuilder onCreated={() => { setBuilding(false); refresh(); }} onCancel={() => setBuilding(false)} />
          ) : (
            <button className="ch-mini-btn" onClick={() => setBuilding(true)}>+ New prediction</button>
          )}
        </div>
      )}
      <div className="ch-admin-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {predictions === null ? (
          <div className="ch-empty">Loading predictions…</div>
        ) : predictions.length === 0 ? (
          <div className="ch-empty">{user.isAdmin ? "No predictions yet — create one above." : "No predictions yet. Check back soon."}</div>
        ) : (
          predictions.map((p) => <PredictionCard key={p.id} prediction={p} user={user} onChanged={refresh} />)
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   Admin tab
--------------------------------------------------------------- */
function AdminTab({ user }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState("");
  const [awardKey, setAwardKey] = useState(null);
  const [awardDelta, setAwardDelta] = useState("");
  const [awardReason, setAwardReason] = useState("");

  const refresh = useCallback(() => {
    api("/users").then(({ users }) => setUsers(users)).catch((err) => setError(err.message));
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const adminCount = users ? Object.values(users).filter((u) => u.isAdmin).length : 0;

  async function toggleAdmin(key) {
    try { await api(`/users/${key}`, { method: "PATCH" }); refresh(); }
    catch (err) { setError(err.message); }
  }
  async function removeUser(key) {
    try { await api(`/users/${key}`, { method: "DELETE" }); refresh(); }
    catch (err) { setError(err.message); }
  }
  async function awardPoints(key) {
    const delta = Number(awardDelta);
    if (!delta) { setError("Enter a non-zero number of points."); return; }
    try {
      await api("/admin/points", { method: "POST", body: JSON.stringify({ userKey: key, delta, reason: awardReason }) });
      setAwardKey(null); setAwardDelta(""); setAwardReason("");
      refresh();
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="ch-panel">
      <div className="ch-admin-section">
        <h3>Class roster</h3>
        {error && <div className="ch-error">{error}</div>}
        {users === null ? (
          <div className="ch-empty">Loading roster…</div>
        ) : (
          Object.entries(users)
            .sort((a, b) => a[1].displayName.localeCompare(b[1].displayName))
            .map(([key, u]) => (
              <div key={key}>
                <div className="ch-user-row">
                  <div className="ch-user-left">
                    <span className="ch-user-display">{u.displayName}</span>
                    <span className="ch-user-account">@{u.accountName} · {u.points} pts</span>
                  </div>
                  <span className={"ch-role-pill" + (u.isAdmin ? " is-admin" : "")}>{u.isAdmin ? "Admin" : "Student"}</span>
                  <div className="ch-user-actions">
                    <button className="ch-mini-btn" onClick={() => setAwardKey(awardKey === key ? null : key)}>Points</button>
                    <button className="ch-mini-btn" disabled={u.isAdmin && adminCount <= 1} onClick={() => toggleAdmin(key)}>
                      {u.isAdmin ? "Remove admin" : "Make admin"}
                    </button>
                    <button className="ch-mini-btn danger" disabled={key === user.key} onClick={() => removeUser(key)}>
                      Delete
                    </button>
                  </div>
                </div>
                {awardKey === key && (
                  <div className="ch-builder-row" style={{ marginBottom: 10, marginTop: -4 }}>
                    <input
                      type="number"
                      className="ch-points-input"
                      placeholder="+/- points"
                      value={awardDelta}
                      onChange={(e) => setAwardDelta(e.target.value)}
                    />
                    <input
                      className="ch-add-game-bar-inline-input"
                      placeholder="Reason (optional)"
                      value={awardReason}
                      onChange={(e) => setAwardReason(e.target.value)}
                    />
                    <button className="ch-mini-btn" onClick={() => awardPoints(key)}>Apply</button>
                  </div>
                )}
              </div>
            ))
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   App
--------------------------------------------------------------- */
export default function App() {
  const [checkedSession, setCheckedSession] = useState(false);
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState("chat");
  const [showSettings, setShowSettings] = useState(false);
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    api("/me").then(({ user }) => setUser(user)).catch(() => {}).finally(() => setCheckedSession(true));
  }, []);

  useEffect(() => {
    if (!user) { setSocket(null); return; }
    const s = io({ withCredentials: true });
    setSocket(s);
    return () => s.disconnect();
  }, [user]);

  // Keep the header's points display fresh whenever points change anywhere
  useEffect(() => {
    if (!socket) return;
    function refreshMe() {
      api("/me").then(({ user }) => setUser(user)).catch(() => {});
    }
    socket.on("points:changed", refreshMe);
    return () => socket.off("points:changed", refreshMe);
  }, [socket]);

  async function handleLogout() {
    try { await api("/logout", { method: "POST" }); } catch { /* ignore */ }
    setUser(null);
    setTab("chat");
  }

  if (!checkedSession) {
    return (
      <div className="ch-root">
        <div className="ch-loading">Loading Class Hub…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="ch-root">
        <AuthScreen onLogin={setUser} />
      </div>
    );
  }

  const initial = user.displayName.trim().charAt(0).toUpperCase() || "?";

  return (
    <div className="ch-root">
      <div className="ch-shell">
        <div className="ch-marquee">
          <div className="ch-brand">
            <div>
              <div className="ch-brand-title">CLASS HUB</div>
              <div className="ch-brand-sub">chat · arcade · roster</div>
            </div>
          </div>
          <div className="ch-topbtns">
            <div className="ch-id-badge">
              <div className="ch-id-avatar">{initial}</div>
              <div>
                <div className="ch-id-name">{user.displayName}</div>
                <div className={"ch-id-role" + (user.isAdmin ? " ch-badge-pink" : "")}>{user.isAdmin ? "Admin" : "Student"}</div>
              </div>
            </div>
            <div className="ch-points-pill">🏅 {user.points ?? 0} pts</div>
            <button className="ch-icon-btn" onClick={() => setShowSettings(true)}>Settings</button>
            <button className="ch-icon-btn" onClick={handleLogout}>Log out</button>
          </div>
        </div>

        <div className="ch-tabs">
          <button className={"ch-tab" + (tab === "chat" ? " active" : "")} onClick={() => setTab("chat")}>
            <span className="ch-live-dot" /> Chat
          </button>
          <button className={"ch-tab" + (tab === "arcade" ? " active" : "")} onClick={() => setTab("arcade")}>
            🕹 Arcade
          </button>
          <button className={"ch-tab" + (tab === "leaderboard" ? " active" : "")} onClick={() => setTab("leaderboard")}>
            🏆 Leaderboard
          </button>
          <button className={"ch-tab" + (tab === "quizzes" ? " active" : "")} onClick={() => setTab("quizzes")}>
            📝 Quizzes
          </button>
          <button className={"ch-tab" + (tab === "predictions" ? " active" : "")} onClick={() => setTab("predictions")}>
            🔮 Predictions
          </button>
          {user.isAdmin && (
            <button className={"ch-tab" + (tab === "admin" ? " active" : "")} onClick={() => setTab("admin")}>
              🛡 Admin
            </button>
          )}
        </div>

        {tab === "chat" && <ChatTab user={user} socket={socket} />}
        {tab === "arcade" && <ArcadeTab user={user} socket={socket} />}
        {tab === "leaderboard" && <LeaderboardTab user={user} socket={socket} />}
        {tab === "quizzes" && <QuizzesTab user={user} socket={socket} />}
        {tab === "predictions" && <PredictionsTab user={user} socket={socket} />}
        {tab === "admin" && user.isAdmin && <AdminTab user={user} />}
      </div>

      {showSettings && (
        <SettingsModal user={user} onClose={() => setShowSettings(false)} onUpdated={(u) => setUser(u)} />
      )}
    </div>
  );
}
