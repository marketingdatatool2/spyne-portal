const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: false }
    : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected pool error:', err.message);
});

// Simple query helper — use everywhere instead of pool.query directly
async function query(text, params) {
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    const dur = Date.now() - start;
    if (dur > 500) console.warn(`[DB SLOW] ${dur}ms — ${text.slice(0, 80)}`);
    return res;
  } catch (err) {
    console.error('[DB ERROR]', err.message, '\nQuery:', text);
    throw err;
  }
}

module.exports = { pool, query };
