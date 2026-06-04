const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
const { generateId, writeLog } = require('../db/helpers');
const { signToken } = require('../middleware/auth');

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, pass, role } = req.body;
    if (!email || !pass || !role) {
      return res.status(400).json({ error: 'Email, password and role are required' });
    }

    const result = await query(
      `SELECT * FROM users WHERE email = LOWER($1) AND role = $2`,
      [email.trim(), role]
    );
    const user = result.rows[0];

    if (!user) {
      // Check if email exists but wrong role — give a better message
      const anyUser = await query('SELECT status FROM users WHERE email = LOWER($1)', [email.trim()]);
      if (anyUser.rows[0]?.status === 'inactive') {
        return res.status(401).json({ error: 'Account is inactive. Contact admin.' });
      }
      return res.status(401).json({ error: 'Invalid credentials or wrong role selected' });
    }

    if (user.status !== 'active') {
      return res.status(401).json({ error: 'Account is inactive. Contact admin.' });
    }

    const valid = await bcrypt.compare(pass, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials or wrong role selected' });
    }

    const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role });
    await writeLog(query, 'login', user.email, `Signed in as ${user.role}`);

    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch (e) { next(e); }
});

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const { name, email, phone, company, city, state, reason } = req.body;
    if (!name || !email || !reason) {
      return res.status(400).json({ error: 'Name, email and reason are required' });
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address' });
    }

    const clean = email.trim().toLowerCase();

    // Check for existing user
    const userCheck = await query('SELECT id FROM users WHERE email = $1', [clean]);
    if (userCheck.rows.length) {
      return res.status(409).json({ error: 'This email is already registered' });
    }

    // Check for existing pending registration
    const regCheck = await query(
      `SELECT id FROM registrations WHERE email = $1 AND status = 'pending'`, [clean]
    );
    if (regCheck.rows.length) {
      return res.status(409).json({ error: 'A registration request for this email is already pending' });
    }

    const id = generateId('reg');
    await query(
      `INSERT INTO registrations (id, name, email, phone, company, city, state, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, name.trim(), clean, phone || '', company || '', city || '', state || '', reason.trim()]
    );
    await writeLog(query, 'register', clean, `New registration from ${name}`);

    res.json({ ok: true, message: 'Registration submitted. Admin will review and send you credentials.' });
  } catch (e) { next(e); }
});

module.exports = router;
