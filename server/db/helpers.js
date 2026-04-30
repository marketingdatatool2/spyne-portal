function generateId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function writeLog(q, action, actor, details) {
  try {
    await q('INSERT INTO logs (action, actor, details) VALUES ($1, $2, $3)', [action, actor, details]);
  } catch (e) {
    console.warn('[LOG WARN]', e.message);
  }
}

module.exports = { generateId, writeLog };
