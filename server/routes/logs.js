const router = require('express').Router();
const { query } = require('../db/pool');
const { requireAdmin } = require('../middleware/auth');

// GET /api/logs — admin only, returns recent activity logs
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 200, 500);
    const result = await query(
      `SELECT id, action, actor, details, created_at
       FROM logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ logs: result.rows.map(l => ({
      id:        l.id,
      action:    l.action,
      actor:     l.actor,
      details:   l.details,
      createdAt: l.created_at,
    }))});
  } catch (e) { next(e); }
});

module.exports = router;
