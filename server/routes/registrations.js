const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
const { generateId, writeLog } = require('../db/helpers');
const { requireAdmin } = require('../middleware/auth');

// GET /api/registrations
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const result = await query('SELECT * FROM registrations ORDER BY created_at DESC');
    res.json({ registrations: result.rows.map(r => ({
      id:        r.id,
      name:      r.name,
      email:     r.email,
      phone:     r.phone,
      company:   r.company,
      city:      r.city,
      state:     r.state,
      reason:    r.reason,
      status:    r.status,
      createdAt: r.created_at,
    }))});
  } catch (e) { next(e); }
});

// POST /api/registrations/:id/approve
router.post('/:id/approve', requireAdmin, async (req, res, next) => {
  try {
    const { password } = req.body;
    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const regRes = await query('SELECT * FROM registrations WHERE id = $1', [req.params.id]);
    const reg    = regRes.rows[0];
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    if (reg.status !== 'pending') return res.status(400).json({ error: 'Registration already processed' });

    // Check no existing user with this email
    const exists = await query('SELECT id FROM users WHERE email = $1', [reg.email]);
    if (exists.rows.length) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    // Create user (carry over all registration fields including city/state)
    const hash = await bcrypt.hash(password, 12);
    const id   = generateId('usr');
    await query(
      `INSERT INTO users (id, name, email, password_hash, role, status, phone, company, city, state)
       VALUES ($1, $2, $3, $4, 'affiliate', 'active', $5, $6, $7, $8)`,
      [id, reg.name, reg.email, hash, reg.phone || '', reg.company || '', reg.city || '', reg.state || '']
    );

    // Mark approved
    await query(
      `UPDATE registrations SET status = 'approved', reviewed_at = NOW() WHERE id = $1`,
      [req.params.id]
    );
    await writeLog(query, 'approveRegistration', req.user.email, `Approved ${reg.email} — account created`);

    res.json({ ok: true });
  } catch (e) { next(e); }
});

// POST /api/registrations/:id/reject
router.post('/:id/reject', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `UPDATE registrations SET status = 'rejected', reviewed_at = NOW() WHERE id = $1 RETURNING id`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Registration not found' });
    await writeLog(query, 'rejectRegistration', req.user.email, `Rejected registration ${req.params.id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
