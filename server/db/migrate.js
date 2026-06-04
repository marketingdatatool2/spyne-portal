require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { query, pool } = require('./pool');
const bcrypt = require('bcryptjs');

async function migrate() {
  console.log('🔄 Running migrations...');

  // ── Users ────────────────────────────────────────────────────────
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('affiliate', 'admin')),
      status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      phone         TEXT DEFAULT '',
      company       TEXT DEFAULT '',
      city          TEXT DEFAULT '',
      state         TEXT DEFAULT '',
      created_at    TIMESTAMPTZ DEFAULT NOW(),
      updated_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Idempotent column additions for existing deployments
  await query(`ALTER TABLE users         ADD COLUMN IF NOT EXISTS city  TEXT DEFAULT ''`);
  await query(`ALTER TABLE users         ADD COLUMN IF NOT EXISTS state TEXT DEFAULT ''`);
  await query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS city  TEXT DEFAULT ''`);
  await query(`ALTER TABLE registrations ADD COLUMN IF NOT EXISTS state TEXT DEFAULT ''`);

  // ── Leads ────────────────────────────────────────────────────────
  await query(`
    CREATE TABLE IF NOT EXISTS leads (
      id               TEXT PRIMARY KEY,
      affiliate_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      icp_name         TEXT DEFAULT '',
      icp_email        TEXT DEFAULT '',
      rooftop          TEXT NOT NULL,
      grp              TEXT DEFAULT '',
      demo_date        TEXT DEFAULT '',
      status           TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','approved','rejected','submitted')),
      created_at       TIMESTAMPTZ DEFAULT NOW(),
      updated_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // ── Deals (filled prospect details) ──────────────────────────────
  await query(`
    CREATE TABLE IF NOT EXISTS deals (
      id               TEXT PRIMARY KEY,
      lead_id          TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      affiliate_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stage            TEXT DEFAULT 'Demo Scheduled',
      demo_date        TEXT DEFAULT '',
      potential_arr    NUMERIC DEFAULT 0,
      rooftop_name     TEXT DEFAULT '',
      group_name       TEXT DEFAULT '',
      num_rooftops     TEXT DEFAULT '',
      total_inventory  TEXT DEFAULT '',
      crm              TEXT DEFAULT '',
      icp_name         TEXT DEFAULT '',
      icp_email        TEXT DEFAULT '',
      icp_phone        TEXT DEFAULT '',
      location         TEXT DEFAULT '',
      products         TEXT DEFAULT '',
      arr_sales        NUMERIC DEFAULT 0,
      expected_closure TEXT DEFAULT '',
      arr_closed       NUMERIC DEFAULT 0,
      closed_on        TEXT DEFAULT '',
      product_closed   TEXT DEFAULT '',
      created_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Idempotent column additions for existing deployments
  await query(`ALTER TABLE deals ADD COLUMN IF NOT EXISTS arr_sales        NUMERIC DEFAULT 0`);
  await query(`ALTER TABLE deals ADD COLUMN IF NOT EXISTS expected_closure TEXT    DEFAULT ''`);
  await query(`ALTER TABLE deals ADD COLUMN IF NOT EXISTS arr_closed       NUMERIC DEFAULT 0`);
  await query(`ALTER TABLE deals ADD COLUMN IF NOT EXISTS closed_on        TEXT    DEFAULT ''`);
  await query(`ALTER TABLE deals ADD COLUMN IF NOT EXISTS product_closed   TEXT    DEFAULT ''`);

  // ── Registrations ────────────────────────────────────────────────
  await query(`
    CREATE TABLE IF NOT EXISTS registrations (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      email       TEXT NOT NULL,
      phone       TEXT DEFAULT '',
      company     TEXT DEFAULT '',
      city        TEXT DEFAULT '',
      state       TEXT DEFAULT '',
      reason      TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected')),
      created_at  TIMESTAMPTZ DEFAULT NOW(),
      reviewed_at TIMESTAMPTZ
    )
  `);

  // ── Audit log ────────────────────────────────────────────────────
  await query(`
    CREATE TABLE IF NOT EXISTS logs (
      id         SERIAL PRIMARY KEY,
      action     TEXT NOT NULL,
      actor      TEXT DEFAULT '',
      details    TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // ── Indexes ──────────────────────────────────────────────────────
  await query(`CREATE INDEX IF NOT EXISTS idx_leads_affiliate   ON leads(affiliate_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_leads_status      ON leads(status)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_deals_lead        ON deals(lead_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_regs_email        ON registrations(email)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_regs_status       ON registrations(status)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_logs_created      ON logs(created_at DESC)`);

  console.log('✅ Tables and indexes ready.');

  // ── Seed admin if not exists ─────────────────────────────────────
  const adminEmail = process.env.ADMIN_EMAIL    || 'admin@spyne.com';
  const adminPass  = process.env.ADMIN_PASSWORD || 'Spyne@Admin123';

  const existing = await query('SELECT id FROM users WHERE email = $1', [adminEmail]);
  if (existing.rows.length === 0) {
    const hash = await bcrypt.hash(adminPass, 12);
    const id   = 'usr_' + Date.now();
    await query(
      `INSERT INTO users (id, name, email, password_hash, role, status)
       VALUES ($1, $2, $3, $4, 'admin', 'active')`,
      [id, 'Admin', adminEmail, hash]
    );
    console.log(`✅ Admin account created: ${adminEmail} / ${adminPass}`);
    console.log('   ⚠️  Change this password immediately after first login!');
  } else {
    console.log(`ℹ️  Admin account already exists: ${adminEmail}`);
  }

  console.log('🎉 Migration complete!');
}

module.exports = { migrate };

// Allow running directly: node server/db/migrate.js
if (require.main === module) {
  migrate()
    .catch(err => {
      console.error('❌ Migration failed:', err.message);
      process.exit(1);
    })
    .finally(() => pool.end());
}
