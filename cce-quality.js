// VibeRounds Pattern Analytics: missingness report and dataset version of one batch (row B7, plan 5.1 and 5.2).
// `db` is anything with query(sql) -> { rows }. Only SELECTs; only the checked batch suffix goes into SQL text.
// The report reads cce_<batch>, so that view must exist (cce.js viewSql). Counts only, never patient data.
// The version hashes the stored resources of the fhir_*_<batch> tables, not the view, so it also changes when a
// field the view does not show changes. Import time is left out. For one consistent picture while an import may be
// running, pass a client inside a REPEATABLE READ transaction.
// Self-test: node cce-quality.js --selftest
'use strict';

const crypto = require('crypto');
const { FHIR_TABLES, ORG_TABLE, validSuffix } = require('./fhir-tables');

const TABLES = Object.freeze([...FHIR_TABLES.map((t) => t.tbl), ORG_TABLE]);
const check = (batch) => { if (!validSuffix(batch)) throw new Error('Invalid batch id'); };

function missingSql(batch) {
  check(batch);
  const none = (c) => `NULLIF(btrim(${c}), '') IS NULL`;
  return `SELECT resource, count(*)::int AS total,
  count(*) FILTER (WHERE t IS NULL)::int AS no_time,
  count(*) FILTER (WHERE ${none('code')})::int AS no_code,
  count(value_num)::int AS numeric_values,
  count(*) FILTER (WHERE value_num IS NOT NULL AND ${none('unit')})::int AS no_unit
FROM cce_${batch} GROUP BY resource ORDER BY resource COLLATE "C"`;
}

function hashSql(table, batch) {
  check(batch);
  if (!TABLES.includes(table)) throw new Error('Unknown table');
  return `SELECT fhir_resource_id AS id, md5(COALESCE(json_content::text, '')) AS h FROM ${table}_${batch} ORDER BY fhir_resource_id COLLATE "C"`;
}

// no_unit is out of numeric_values (elements with a number), the other two are out of total.
async function missingness(db, batch) {
  const { rows } = await db.query(missingSql(batch));
  return rows.map((r) => ({ ...r }));
}

// { batch, counts: { table: rows }, hash } : the same stored data gives the same hash.
async function datasetVersion(db, batch) {
  check(batch);
  const sha = crypto.createHash('sha256');
  const counts = {};
  for (const table of TABLES) {
    const { rows } = await db.query(hashSql(table, batch));
    counts[table] = rows.length;
    sha.update(JSON.stringify([table, rows.map((r) => [r.id, r.h])]) + '\n');
  }
  return { batch, counts, hash: sha.digest('hex') };
}

module.exports = { TABLES, missingSql, hashSql, missingness, datasetVersion };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.ok(missingSql('demo').includes('FROM cce_demo GROUP BY resource'));
  assert.ok(hashSql('fhir_patient', 'demo').includes('FROM fhir_patient_demo ORDER BY'));
  for (const bad of ['', 'x;drop', 'A']) assert.throws(() => missingSql(bad), /Invalid batch/);
  assert.throws(() => hashSql('pa_pattern', 'demo'), /Unknown table/);
  const fake = (h) => ({ query: async (sql) => ({ rows: sql.includes('fhir_patient_') ? [{ id: 'p1', h }] : [] }) });
  (async () => {
    const a = await datasetVersion(fake('aa'), 'demo');
    assert.strictEqual(a.counts.fhir_patient, 1);
    assert.match(a.hash, /^[0-9a-f]{64}$/);
    assert.strictEqual((await datasetVersion(fake('aa'), 'demo')).hash, a.hash);
    assert.notStrictEqual((await datasetVersion(fake('bb'), 'demo')).hash, a.hash);
    console.log('cce-quality.js selftest: ok');
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
