require('dotenv').config();
const express   = require('express');
const cors      = require('cors');
const rateLimit = require('express-rate-limit');
const path      = require('path');
const { pool }  = require('./db/pool');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ──────────────────────────────────────────────────────
app.use(cors({ origin: process.env.FRONTEND_URL || '*', credentials: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// General rate limit
app.use('/api/', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down.' },
}));

// Tighter limit on login to prevent brute-force
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
}));

// ── Routes ──────────────────────────────────────────────────────────
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/leads',         require('./routes/leads'));
app.use('/api/users',         require('./routes/users'));
app.use('/api/registrations', require('./routes/registrations'));

// ── Health check ────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected', ts: new Date().toISOString() });
  } catch {
    res.status(500).json({ status: 'error', db: 'disconnected' });
  }
});

// ── Serve frontend SPA ───────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ── Global error handler ─────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

// ── Start ─────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`✅  Spyne Portal running on port ${PORT}`);

  // Auto-run migrations on startup in production
  if (process.env.NODE_ENV === 'production' || process.env.AUTO_MIGRATE === 'true') {
    try {
      console.log('🔄  Running auto-migration...');
      const { execSync } = require('child_process');
      execSync('node server/db/migrate.js', { stdio: 'inherit' });
    } catch (e) {
      console.error('⚠️  Migration warning:', e.message);
    }
  }
});
