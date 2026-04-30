# Spyne Affiliate Lead Portal

Full-stack portal: Express + PostgreSQL backend, single-page HTML frontend, deployed on Railway.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | Single HTML file (vanilla JS, no build step) |
| Backend | Node.js + Express |
| Database | PostgreSQL (hosted on Railway) |
| Hosting | Railway (backend + DB together) |
| Auth | JWT tokens (12h expiry) |
| Passwords | bcrypt (12 rounds) |

## Database Schema

```
users           — accounts for affiliates and admins
leads           — approval requests submitted by affiliates
deals           — filled prospect details (the real data)
registrations   — self-signup requests awaiting admin approval
logs            — full audit trail
```

---

## Deploy to Railway (step by step)

### Step 1 — Push code to GitHub

1. Go to [github.com](https://github.com) → **New repository**
2. Name it `spyne-portal` → **Private** → Create
3. Click **uploading an existing file** → drag all files from this folder
   (include `server/`, `public/`, `package.json`, `railway.toml`, `.gitignore`)
4. Click **Commit changes**

### Step 2 — Create Railway project

1. Go to [railway.app](https://railway.app) → **Sign up with GitHub** (free)
2. Click **New Project → Deploy from GitHub repo**
3. Select your `spyne-portal` repo → **Deploy Now**
4. Railway detects Node.js and starts building automatically

### Step 3 — Add PostgreSQL database

In your Railway project:
1. Click **+ New** → **Database → Add PostgreSQL**
2. Railway creates a Postgres instance and links it to your project
3. Click the Postgres service → **Connect** tab → copy the **DATABASE_URL**
   (it looks like `postgresql://postgres:xxxx@monorail.proxy.rlwy.net:PORT/railway`)

### Step 4 — Set environment variables

In Railway → your app service → **Variables** tab, add:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Paste the URL from Step 3 |
| `JWT_SECRET` | Run `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` and paste the output |
| `ADMIN_EMAIL` | Your admin email (e.g. `admin@spyne.com`) |
| `ADMIN_PASSWORD` | A strong password for the first admin |
| `AUTO_MIGRATE` | `true` |
| `NODE_ENV` | `production` |

> Railway automatically provides `DATABASE_URL` if you add Postgres to the same project — you can also reference it as `${{Postgres.DATABASE_URL}}` in Railway's variable editor.

### Step 5 — Get your URL

1. Railway → your app service → **Settings → Networking**
2. Click **Generate Domain** → you get `your-app.up.railway.app`
3. Your portal is live at that URL

**That's it.** The app runs `migrate.js` automatically on first start — it creates all tables and seeds your admin account.

---

## First Login

After deploy, go to your Railway URL and sign in:
- **Role:** Admin
- **Email:** whatever you set as `ADMIN_EMAIL`
- **Password:** whatever you set as `ADMIN_PASSWORD`

Then go to **Users** tab to add affiliates, or share the registration link so affiliates can request access.

---

## Local Development

```bash
# 1. Clone
git clone https://github.com/YOUR_USERNAME/spyne-portal.git
cd spyne-portal

# 2. Install
npm install

# 3. Set up env
cp .env.example .env
# Edit .env — set DATABASE_URL to your local Postgres

# 4. Create local DB (if you have Postgres installed)
createdb spyne_portal

# 5. Run migrations
node server/db/migrate.js

# 6. Start
npm run dev   # uses nodemon for auto-reload

# Open http://localhost:3000
```

---

## Updating the Portal

Edit files locally → push to GitHub → Railway auto-redeploys in ~60 seconds.

Or edit directly on GitHub (click any file → pencil icon) — Railway picks it up automatically.

---

## API Reference

```
POST   /api/auth/login                   Sign in
POST   /api/auth/register                Submit registration request

GET    /api/leads                        Get leads (role-filtered)
POST   /api/leads                        Submit new lead
PATCH  /api/leads/:id/status             Admin: approve / reject
POST   /api/leads/:id/details            Submit prospect details

GET    /api/users                        Admin: list users
POST   /api/users                        Admin: add user
DELETE /api/users/:id                    Admin: remove user

GET    /api/registrations                Admin: list registrations
POST   /api/registrations/:id/approve    Admin: approve + create account
POST   /api/registrations/:id/reject     Admin: reject

GET    /api/health                       Health check (includes DB ping)
```
