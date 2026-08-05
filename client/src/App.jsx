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
   Admin tab
--------------------------------------------------------------- */
function AdminTab({ user }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState("");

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
              <div className="ch-user-row" key={key}>
                <div className="ch-user-left">
                  <span className="ch-user-display">{u.displayName}</span>
                  <span className="ch-user-account">@{u.accountName}</span>
                </div>
                <span className={"ch-role-pill" + (u.isAdmin ? " is-admin" : "")}>{u.isAdmin ? "Admin" : "Student"}</span>
                <div className="ch-user-actions">
                  <button className="ch-mini-btn" disabled={u.isAdmin && adminCount <= 1} onClick={() => toggleAdmin(key)}>
                    {u.isAdmin ? "Remove admin" : "Make admin"}
                  </button>
                  <button className="ch-mini-btn danger" disabled={key === user.key} onClick={() => removeUser(key)}>
                    Delete
                  </button>
                </div>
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
          {user.isAdmin && (
            <button className={"ch-tab" + (tab === "admin" ? " active" : "")} onClick={() => setTab("admin")}>
              🛡 Admin
            </button>
          )}
        </div>

        {tab === "chat" && <ChatTab user={user} socket={socket} />}
        {tab === "arcade" && <ArcadeTab user={user} socket={socket} />}
        {tab === "admin" && user.isAdmin && <AdminTab user={user} />}
      </div>

      {showSettings && (
        <SettingsModal user={user} onClose={() => setShowSettings(false)} onUpdated={(u) => setUser(u)} />
      )}
    </div>
  );
}
