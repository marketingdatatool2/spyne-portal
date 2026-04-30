const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
const { generateId, writeLog } = require('../db/helpers');
const { requireAdmin } = require('../middleware/auth');

// GET /api/users
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, name, email, role, status, phone, company, created_at
       FROM users ORDER BY created_at DESC`
    );
    res.json({ users: result.rows.map(u => ({
      id:        u.id,
      name:      u.name,
      email:     u.email,
      role:      u.role,
      status:    u.status,
      phone:     u.phone,
      company:   u.company,
      createdAt: u.created_at,
    }))});
  } catch (e) { next(e); }
});

// POST /api/users
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, email, pass, role } = req.body;
    if (!name || !email || !pass || !role) {
      return res.status(400).json({ error: 'Name, email, password and role are all required' });
    }
    if (!['affiliate', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Role must be "affiliate" or "admin"' });
    }

    const clean = email.trim().toLowerCase();
    const exists = await query('SELECT id FROM users WHERE email = $1', [clean]);
    if (exists.rows.length) return res.status(409).json({ error: 'Email already exists' });

    const hash = await bcrypt.hash(pass, 12);
    const id   = generateId('usr');
    await query(
      `INSERT INTO users (id, name, email, password_hash, role, status)
       VALUES ($1, $2, $3, $4, $5, 'active')`,
      [id, name.trim(), clean, hash, role]
    );
    await writeLog(query, 'addUser', req.user.email, `Added ${role}: ${clean}`);

    res.json({ user: { id, name: name.trim(), email: clean, role, status: 'active' } });
  } catch (e) { next(e); }
});

// DELETE /api/users/:id
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: "You can't delete your own account" });
    }
    const result = await query('DELETE FROM users WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });

    await writeLog(query, 'deleteUser', req.user.email, `Deleted user ${req.params.id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
