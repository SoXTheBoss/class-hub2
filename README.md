# Class Hub

A little website for your class: login (account name + display name + password),
live chat, an Arcade tab admins can add games to, and admin moderation tools.

- `server/` — Node.js + Express + Socket.io backend. Data (accounts, chat,
  games) is stored in a SQLite-compatible database via libSQL. In production
  this is a **free Turso database** so your data survives restarts even on
  a free hosting plan. While developing on your own machine, it automatically
  falls back to a local file — zero setup needed.
- `client/` — React + Vite frontend. Gets built into static files that the
  server serves directly, so it all ends up as **one deployable app**.

---

## 1. Run it on your own computer first

You'll need [Node.js](https://nodejs.org) 18 or newer installed.

```bash
cd server && npm install
cd ../client && npm install
```

**Start the backend** (in one terminal):

```bash
cd server
npm run dev
```

You should see:

```
Created default admin account -> account name: admin | password: changeme123
Class Hub server running on port 3001
```

(This automatically creates `server/data/local.db` for you — no database
setup needed for local development.)

**Start the frontend** (in a second terminal):

```bash
cd client
npm run dev
```

Open the URL it prints (usually `http://localhost:5173`). Log in with
`admin` / `changeme123`, then go to **Settings** and change that password
immediately — anyone who reads this file knows the default.

---

## 2. Create a free Turso database (for production)

Turso gives you a small free hosted SQLite-compatible database — this is
what lets your data (accounts, chat, games) persist even though your web
host's own filesystem resets on every restart.

1. Go to **[turso.tech](https://turso.tech)** and sign up (GitHub login is
   easiest).
2. Once you're in the dashboard, create a new database (any name, e.g.
   `class-hub`). Pick the region closest to you or your class.
3. Open the database and find:
   - Its **connection URL** — looks like `libsql://class-hub-yourname.turso.io`
   - An **auth token** — the dashboard has a "Create Token" button; generate
     one and copy it immediately (it's only shown once).
4. Keep both of those handy — you'll paste them into your host's environment
   variables in the next step.

You won't need to run any SQL yourself — the app creates its own tables
automatically the first time it starts up.

---

## 3. Put it online, for free, on Render

1. **Push your code to GitHub** (if you haven't already):
   ```bash
   git init
   git add .
   git commit -m "Class Hub"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/class-hub.git
   git push -u origin main
   ```

2. Go to **[render.com](https://render.com)** and sign up (GitHub login is
   easiest).
3. Click **New +** → **Web Service**, and connect your repo.
4. Fill in the settings:
   - **Root Directory:** leave blank (the repo root)
   - **Instance Type:** **Free** — no disk needed anymore, since your data
     now lives in Turso instead of on Render's filesystem.
   - **Build Command:**
     ```
     npm install --prefix client && npm run build --prefix client && npm install --prefix server
     ```
   - **Start Command:**
     ```
     node server/index.js
     ```
5. Under **Environment**, add these variables:
   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `SESSION_SECRET` | any long random string (e.g. generate one at [random.org](https://www.random.org/strings/)) |
   | `DEFAULT_ADMIN_PASSWORD` | a password you'll use once, then change |
   | `TURSO_DATABASE_URL` | the `libsql://...` URL from Turso, step 2 |
   | `TURSO_AUTH_TOKEN` | the auth token you generated in Turso, step 2 |
6. Click **Create Web Service**. The first deploy takes a couple of minutes.

When it's done, Render gives you a URL like `https://class-hub.onrender.com`
— that's your website. Share it with your class.

**One thing to know about the free tier:** Render's free instances "sleep"
after about 15 minutes with no traffic, and take ~30-60 seconds to wake back
up on the next visit. That's normal, costs nothing, and your data is safe in
Turso the whole time regardless of whether the app is asleep or awake.

### First login

Go to the URL, sign in with `admin` and whatever you set
`DEFAULT_ADMIN_PASSWORD` to, then immediately open **Settings** and change
the password to something only you know.

### Optional: a custom domain

If you own a domain, Render's dashboard has a **Custom Domains** tab under
your service — add your domain there and follow the DNS instructions
(usually one `CNAME` record). It's free on Render, you just need the domain
itself (e.g. from Namecheap or Cloudflare, a few dollars a year).

---

## 4. Notes on how it works

- **Passwords** are hashed with bcrypt server-side — never stored or sent
  in plain text.
- **Login sessions** are stored in a signed, `httpOnly` cookie, so people
  stay logged in across page refreshes.
- **Chat** is pushed instantly to everyone connected via Socket.io — no
  polling or refreshing needed.
- **Data** lives in Turso in production, or a local SQLite file
  (`server/data/local.db`) when developing locally — same code either way,
  it just depends on whether `TURSO_DATABASE_URL` is set. See `server/store.js`.
- To reset everything in production (wipe all accounts/messages/games),
  go into the Turso dashboard and delete/recreate the database, or run
  `DROP TABLE users; DROP TABLE messages; DROP TABLE games;` from Turso's
  built-in SQL console — a fresh schema (with a new default admin) is
  created automatically the next time the app starts.

## 5. Things worth doing before sharing the link widely

- Change the default admin password immediately (see above).
- Set a real, random `SESSION_SECRET` in production — don't leave a
  placeholder value.
- Only add game links from sites you trust — the Arcade tab loads them in
  an embedded frame, and some sites block embedding entirely (a
  fallback "open in a new tab" link is provided for those).
