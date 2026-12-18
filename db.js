// VibeRounds Pattern Analytics: database pools (row A5a) and read-only guard (row A5b).
// `pool` owns the tables and is used for sign-in, audit and writes. `readonly` is a SELECT-only role (db-readonly.sql)
// and is the only pool analytics may use. REQUIRE_READONLY is on unless it is exactly "false" (fail closed).
// Self-test:  node db.js --selftest
'use strict';

const fs = require('fs');

// Tables the read-only role must never read (password hashes, session tokens, audit trail).
const SENSITIVE_TABLES = ['users', 'sessions', 'audit_log'];

// TLS checks the server certificate. DB_SSL_CA (PEM text or file path) adds an authority; DB_SSL_INSECURE=true turns the check off.
function sslOption(url, env) {
  const on = env.DB_SSL === 'true' || (env.DB_SSL !== 'false' && /\.render\.com/.test(url));
  if (!on) return false;
  const o = { rejectUnauthorized: String(env.DB_SSL_INSECURE).toLowerCase() !== 'true' };
  const ca = (env.DB_SSL_CA || '').trim();
  if (ca) o.ca = /BEGIN CERTIFICATE/.test(ca) ? ca : fs.readFileSync(ca, 'utf8');
  return o;
}

// The same database login, however the URL is spelled.
function sameLogin(a, b) {
  const key = (u) => { try { const x = new URL(u); return [x.username, x.hostname.toLowerCase(), x.port || '5432', x.pathname].join('|'); } catch { return u; } };
  return key(a) === key(b);
}

// Creating a pool does not connect, so this throws only for wrong settings.
function makePools({ env = process.env, Pool = require('pg').Pool, logger = console } = {}) {
  const url = (env.DATABASE_URL || '').trim();
  const roUrl = (env.DATABASE_READONLY_URL || '').trim();
  const required = String(env.REQUIRE_READONLY).trim().toLowerCase() !== 'false';
  if (!url) throw new Error('DATABASE_URL is not set.');
  let problem = null;
  if (!roUrl) problem = 'DATABASE_READONLY_URL is not set. Create the role with db-readonly.sql and set the URL.';
  else if (sameLogin(url, roUrl)) problem = 'DATABASE_READONLY_URL uses the same login as DATABASE_URL: it must be a separate SELECT-only role.';
  if (problem && required) throw new Error(`REQUIRE_READONLY is on: ${problem}`);
  if (problem) logger.warn(`WARNING: ${problem} Analytics would run with the owner connection (synthetic data only).`);
  if (String(env.DB_SSL_INSECURE).toLowerCase() === 'true') logger.warn('WARNING: DB_SSL_INSECURE=true: the database certificate is not checked.');
  const make = (u) => {
    const p = new Pool({ connectionString: u, ssl: sslOption(u, env) });
    if (p.on) p.on('error', (e) => logger.error('Database pool error:', e.message));   // an idle client dropping must not stop the server
    // JIT compiling the big date-parsing view costs seconds per query (5.5 s of 5.5 s on 32 000 rows; 0.3 s without it), so it is off per connection.
    // A connect hook, not a startup option: hosted poolers refuse those. DB_JIT=on keeps the server default. A failed SET is ignored.
    if (p.on && String(env.DB_JIT).trim().toLowerCase() !== 'on') p.on('connect', (c) => { Promise.resolve(c.query('SET jit = off')).catch(() => {}); });
    return p;
  };
  const pool = make(url);
  return { pool, readonly: problem ? pool : make(roUrl), isolated: !problem, required };
}

// Run with the OWNER pool after the tables exist: takes the sensitive tables away from the read-only role again.
async function lockReadonlyRole(db, role = 'pa_readonly') {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error('bad role name');
  const found = await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  if (!found.rows.length) return;
  for (const t of SENSITIVE_TABLES) {
    const has = await db.query('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${t}`]);
    if (has.rows[0].ok) await db.query(`REVOKE ALL ON public.${t} FROM ${role}`);
  }
}

// Run with the READ-ONLY pool: an empty list means the role cannot write and cannot read the sensitive tables.
async function checkReadonlyRole(db) {
  const who = (await db.query(`SELECT current_user AS who, r.rolsuper, has_schema_privilege(current_user, 'public', 'CREATE') AS can_create
    FROM pg_roles r WHERE r.rolname = current_user`)).rows[0];
  if (!who) return ['the role could not be checked'];
  const problems = [];
  if (who.rolsuper) problems.push(`${who.who} is a superuser`);
  if (who.can_create) problems.push(`${who.who} can create objects in schema public`);
  const writable = await db.query(`SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') OR has_any_column_privilege(c.oid, 'INSERT, UPDATE'))
    ORDER BY 1 LIMIT 5`);
  if (writable.rows.length) problems.push(`${who.who} can write to: ${writable.rows.map((r) => r.name).join(', ')}`);
  const readable = await db.query(`SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ANY($1) AND has_any_column_privilege(c.oid, 'SELECT') ORDER BY 1`, [SENSITIVE_TABLES]);
  if (readable.rows.length) problems.push(`${who.who} can read: ${readable.rows.map((r) => r.name).join(', ')}`);
  return problems;
}

// Start-up check (wired in by row A5d). Throws when REQUIRE_READONLY is on and the role is not safe.
async function verifyReadonly({ pool, readonly, isolated, required }, logger = console) {
  if (!isolated) return;                       // makePools has already refused or warned
  await lockReadonlyRole(pool);
  const problems = await checkReadonlyRole(readonly);
  if (!problems.length) return;
  const msg = 'Read-only connection is not safe: ' + problems.join('; ');
  if (required) throw new Error(msg);
  logger.warn('WARNING: ' + msg);
}

async function selftest() {
  const assert = require('assert');
  class Stub { constructor(o) { this.o = o; } }
  const quiet = { warn() {}, error() {} };
  const env = { DATABASE_URL: 'postgres://app:x@h/db', DATABASE_READONLY_URL: 'postgres://ro:y@h/db' };
  const p = makePools({ env, Pool: Stub, logger: quiet });
  assert.ok(p.isolated && p.required && p.readonly !== p.pool);
  assert.throws(() => makePools({ env: { DATABASE_URL: env.DATABASE_URL }, Pool: Stub, logger: quiet }), /REQUIRE_READONLY/);
  console.log('db.js selftest: ok');
}

module.exports = { makePools, sslOption, lockReadonlyRole, checkReadonlyRole, verifyReadonly, SENSITIVE_TABLES };

if (require.main === module && process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
