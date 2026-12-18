// VibeRounds Pattern Analytics: deleting a population, part 1 (row PP4, plan section 6, PD-35).
// - plan(pool, key): a dry run. Says what a delete would remove (tables and their rows, element views, stored summaries) and
//   what it cannot say yet (runs citing the population). It changes nothing. Counts only; every count under 5 is "<5" (PD-10).
// - Table population_deleted: the tombstone (key, batches, masked counts, who, when). Append-only: UPDATE, DELETE and TRUNCATE are
//   refused by triggers (the same limit as the audit log: a database superuser can still drop the triggers). No patient data.
// - tombstone(db, plan, who): writes one tombstone row. Row PP5 calls it inside the delete transaction.
// - remove(pool, key, who, { busy }): row PP5. One transaction: plan again, drop the element views and the batch tables, delete the stored
//   summaries, write the tombstone. Any failure rolls everything back. A group removes all its batches or none.
//   `busy(batches)` says whether a job works on one of them (jobs.js does not record batches, so the caller supplies the check).
// Owner pool only. Names that reach SQL text are checked suffixes from the catalog; the key is checked by population.js.
// Self-test: node population-delete.js --selftest
'use strict';

const { FHIR_TABLES, ORG_TABLE, validSuffix, isReservedSuffix } = require('./fhir-tables');
const { parse, suffixes } = require('./population');
const { hide } = require('./cascade-strength');
const { checkPayload } = require('./batch-summary');

const PREFIX = 'fhir_patient_';
const TABLES = Object.freeze([...FHIR_TABLES.map((t) => ({ name: t.tbl, label: t.res })), { name: ORG_TABLE, label: 'Organization' }]);
const WHO_MAX = 254;

const STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS population_deleted (
     id bigserial PRIMARY KEY,
     population_key text NOT NULL CHECK (population_key ~ '^(group|batch):[a-z0-9_]+$'),
     batches text[] NOT NULL CHECK (cardinality(batches) >= 1),
     counts jsonb NOT NULL,
     deleted_by text NOT NULL CHECK (deleted_by <> ''),
     deleted_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE OR REPLACE FUNCTION pd_tombstone_guard() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION '% is append-only (PD-35)', TG_TABLE_NAME; END $$`,
  'DROP TRIGGER IF EXISTS population_deleted_row ON population_deleted',
  'CREATE TRIGGER population_deleted_row BEFORE UPDATE OR DELETE ON population_deleted FOR EACH ROW EXECUTE FUNCTION pd_tombstone_guard()',
  'DROP TRIGGER IF EXISTS population_deleted_truncate ON population_deleted',
  'CREATE TRIGGER population_deleted_truncate BEFORE TRUNCATE ON population_deleted FOR EACH STATEMENT EXECUTE FUNCTION pd_tombstone_guard()'
]);

function register(schema) { schema.register('population-delete', [...STATEMENTS]); return schema; }

// Every batch that has a patient table (same catalog rule as the list of populations).
const BATCHES_SQL = `SELECT substr(c.relname, ${PREFIX.length + 1}) AS batch FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND left(c.relname, ${PREFIX.length}) = '${PREFIX}' ORDER BY c.relname COLLATE "C"`;
const EXISTING_SQL = `SELECT c.relname AS name, c.relkind AS kind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v') AND c.relname = ANY($1::text[])`;
const SUMMARIES_SQL = 'SELECT count(*)::int AS n FROM batch_summary WHERE batch = ANY($1::text[])';

const checked = (b) => { if (!validSuffix(b)) throw new Error('Invalid batch id'); return b; };
const refuse = (key, code, reason) => ({ ok: false, key, refused: { code, reason } });

// Dry run. Never throws for a bad or unknown key: it answers { ok: false, refused: { code, reason } }.
async function plan(pool, key) {
  const p = parse(key);
  if (!p) return refuse(key, 'BAD_KEY', 'This is not a valid population key.');
  const all = (await pool.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
  const members = suffixes(key, all).sort();
  if (!members.length) return refuse(key, 'NO_POPULATION', 'This population does not exist.');
  if (members.some(isReservedSuffix)) return refuse(key, 'RESERVED', 'The EMR feed is not part of this app and is never deleted here.');

  const names = members.flatMap((b) => [...TABLES.map((t) => `${t.name}_${checked(b)}`), `cce_${b}`]);
  const present = new Map((await pool.query(EXISTING_SQL, [names])).rows.map((r) => [r.name, r.kind]));
  const tables = [], by = {};
  let rows = 0;
  for (const b of members) {
    for (const t of TABLES) {
      const name = `${t.name}_${b}`;
      if (present.get(name) !== 'r') continue;
      const n = (await pool.query(`SELECT count(*)::int AS n FROM ${name}`)).rows[0].n;   // name = fixed table + checked suffix
      rows += n; by[t.label] = (by[t.label] || 0) + n;
      tables.push({ name, rows: hide(n) });
    }
  }
  const views = members.map((b) => `cce_${b}`).filter((v) => present.get(v) === 'v');
  const summaries = (await pool.query(SUMMARIES_SQL, [members])).rows[0].n;
  const counts = {
    tables: tables.length, views: views.length, summaries: hide(summaries), rows: hide(rows),
    by_resource: Object.entries(by).map(([resource, n]) => ({ resource, rows: hide(n) }))   // a list: a key named after a record field would be refused by checkPayload
  };
  return {
    ok: true, refused: null, key, type: p.type, name: p.name, batches: members, tables, views, summaries: hide(summaries),
    runs: { recorded: false, note: 'Not recorded yet: saved evidence does not store its population and runs arrive with row C11.' },
    tombstone: { population_key: key, batches: members, counts }
  };
}

// One tombstone row. `db` is the owner pool or a client inside the delete transaction. Counts only: a payload holding a record key is refused.
async function tombstone(db, planned, who) {
  if (!planned || !planned.ok || !planned.tombstone) throw new Error('A tombstone needs an accepted plan');
  const by = typeof who === 'string' ? who.trim().slice(0, WHO_MAX) : '';
  if (!by) throw new Error('A tombstone needs the name of who deleted');
  const t = planned.tombstone;
  const { rows } = await db.query(
    'INSERT INTO population_deleted (population_key, batches, counts, deleted_by) VALUES ($1, $2::text[], $3::jsonb, $4) RETURNING id, deleted_at',
    [t.population_key, t.batches, checkPayload(t.counts), by]);
  return rows[0];
}

// Row PP5. `pool` is the owner pool (needs connect()). Never throws for a refusal: answers { ok: false, refused: { code, reason } }.
async function remove(pool, key, who, opts = {}) {
  if (typeof opts.busy !== 'function') throw new Error('remove needs a busy(batches) check for running jobs');
  const by = typeof who === 'string' ? who.trim().slice(0, WHO_MAX) : '';
  if (!by) throw new Error('A delete needs the name of who deleted');
  if (!parse(key)) return refuse(key, 'BAD_KEY', 'This is not a valid population key.');   // a malformed key never opens a transaction
  const client = await pool.connect();
  let open = false;
  try {
    await client.query('BEGIN'); open = true;
    await client.query("SELECT pg_advisory_xact_lock(hashtext('population-delete'))");   // one delete at a time
    const planned = await plan(client, key);                                               // looked at again inside the transaction
    if (!planned.ok) { await client.query('ROLLBACK'); open = false; return planned; }
    if (await opts.busy([...planned.batches])) { await client.query('ROLLBACK'); open = false; return refuse(key, 'JOB_RUNNING', 'A job is still running on this population. Cancel it or wait.'); }
    for (const v of planned.views) await client.query(`DROP VIEW IF EXISTS ${/^cce_[a-z0-9_]+$/.test(v) ? v : checked('!')}`);   // v = cce_ + checked suffix
    for (const t of planned.tables) await client.query(`DROP TABLE IF EXISTS ${/^fhir_[a-z_]+_[a-z0-9_]+$/.test(t.name) ? t.name : checked('!')}`);
    await client.query('DELETE FROM batch_summary WHERE batch = ANY($1::text[])', [planned.batches]);
    const t = await tombstone(client, planned, by);
    await client.query('COMMIT'); open = false;
    return { ok: true, refused: null, key, batches: planned.batches, removed: planned.tombstone.counts, tombstone_id: t.id, deleted_at: t.deleted_at };
  } catch (e) {
    if (open) await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

module.exports = { STATEMENTS, TABLES, BATCHES_SQL, register, plan, tombstone, remove };

module.exports.selftest = async () => {
  const assert = require('assert');
  const { createSchema } = require('./schema');
  assert.throws(() => register(register(createSchema())), /twice/);                   // passes the schema safety check once
  const sql = STATEMENTS.join('\n');
  assert.ok(sql.includes('population_deleted_row BEFORE UPDATE OR DELETE') && sql.includes('population_deleted_truncate BEFORE TRUNCATE'));
  const db = { calls: [], async query(s, p) { this.calls.push([s, p]); return { rows: [{ id: 1, deleted_at: 'x' }] }; } };
  const ok = { ok: true, tombstone: { population_key: 'batch:a', batches: ['a'], counts: { rows: '<5' } } };
  await assert.rejects(tombstone(db, { ok: false }, 'a@b.c'), /accepted plan/);
  await assert.rejects(tombstone(db, ok, '  '), /who deleted/);
  await assert.rejects(tombstone(db, { ok: true, tombstone: { ...ok.tombstone, counts: { patient_id: 'p1' } } }, 'a@b.c'), /counts and labels only/);
  await tombstone(db, ok, 'a@b.c');
  assert.deepStrictEqual(db.calls[0][1], ['batch:a', ['a'], '{"rows":"<5"}', 'a@b.c']);
  for (const bad of ['', 'demo', 'group:a b', null]) assert.strictEqual((await plan(db, bad)).refused.code, 'BAD_KEY');
  const noPool = { connect: async () => { throw new Error('must not connect'); } };
  await assert.rejects(remove(noPool, 'batch:a', 'a@b.c', {}), /busy/);
  await assert.rejects(remove(noPool, 'batch:a', ' ', { busy: () => false }), /who deleted/);
  console.log('population-delete.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest().catch((e) => { console.error(e); process.exit(1); });
