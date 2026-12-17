// VibeRounds Pattern Analytics: schema bootstrap (row A5c). Later rows register their pa_ tables here; steps run in the
// order registered, in one transaction, on every start, so every statement must be safe to repeat.
// Self-test:  node schema.js --selftest
'use strict';

const LOCK_KEY = 5137001;   // advisory lock so two servers starting together do not run the steps at once

// A plain check against common mistakes, not a SQL parser.
function unsafeReason(sql) {
  if (/\b(DROP\s+(TABLE|SCHEMA|COLUMN|DATABASE)|TRUNCATE\s+(TABLE\s+)?\w+\s*(;|$)|DELETE\s+FROM)/i.test(sql)) return 'it removes data';
  if (/\bCREATE\s+(UNIQUE\s+)?(TABLE|INDEX|SEQUENCE|SCHEMA)\b(?!\s+IF\s+NOT\s+EXISTS)/i.test(sql)) return 'CREATE without IF NOT EXISTS';
  return null;
}

function createSchema() {
  const steps = [];
  function register(name, statements) {
    if (steps.some((s) => s.name === name)) throw new Error(`schema step "${name}" is registered twice`);
    const list = [].concat(statements);
    for (const sql of list) {
      const why = unsafeReason(sql);
      if (why) throw new Error(`schema step "${name}": ${why}`);
    }
    steps.push({ name, statements: list });
  }
  async function run(pool) {
    const client = await pool.connect();
    let current = null;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      for (const step of steps) {
        current = step.name;
        for (const sql of step.statements) await client.query(sql);
      }
      await client.query('COMMIT');
      return steps.map((s) => s.name);
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`schema bootstrap failed${current ? ` in step "${current}"` : ''}: ${e.message}`);
    } finally {
      client.release();
    }
  }
  return { register, run };
}

async function selftest() {
  const assert = require('assert');
  const s = createSchema();
  s.register('a', 'CREATE TABLE IF NOT EXISTS pa_x (id int)');
  assert.throws(() => s.register('b', 'CREATE TABLE pa_y (id int)'), /IF NOT EXISTS/);
  console.log('schema.js selftest: ok');
}

module.exports = { createSchema, schema: createSchema() };

if (require.main === module && process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
