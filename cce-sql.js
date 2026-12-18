// VibeRounds Pattern Analytics: SQL text for the time columns of cce_<batch> (row B5a, PD-12, plan 5.1). No database.
// Built from the PRIMARY table in cce-time.js, with the same rules as timeOf: primary kind only, first readable path wins,
// t is ISO text in UTC, bad or impossible text gives null and never an error (every cast comes after a regex match).
// Only PRIMARY constants and a checked column name go into the SQL, never data values.
// Self-test: node cce-sql.js --selftest
'use strict';

const { PRIMARY } = require('./cce-time');

const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;
const PATH = /^[A-Za-z]+(\.[A-Za-z]+)*$/;
const RE = '^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2})(?:T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\\.([0-9]+))?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?)?)?$';

const n = (i) => `m[${i}]::int`;
const DAYS = `CASE WHEN ${n(2)} IN (4,6,9,11) THEN 30 WHEN ${n(2)} <> 2 THEN 31 WHEN ${n(1)} % 4 = 0 AND (${n(1)} % 100 <> 0 OR ${n(1)} % 400 = 0) THEN 29 ELSE 28 END`;
// Nested CASE, not AND: PostgreSQL only promises evaluation order for CASE.
const VALID = `CASE WHEN m IS NULL OR ${n(1)} < 1 THEN false`
  + ` WHEN m[2] IS NOT NULL AND ${n(2)} NOT BETWEEN 1 AND 12 THEN false`
  + ` WHEN m[3] IS NOT NULL AND ${n(3)} NOT BETWEEN 1 AND ${DAYS} THEN false`
  + ` WHEN m[4] IS NOT NULL AND (${n(4)} > 23 OR ${n(5)} > 59 OR COALESCE(${n(6)}, 0) > 60) THEN false`
  + ` WHEN m[8] <> 'Z' AND (substr(m[8], 2, 2)::int > 14 OR substr(m[8], 5, 2)::int > 59) THEN false`
  + ' ELSE true END';
const OFFSET = `CASE WHEN m[8] IS NULL OR m[8] = 'Z' THEN 0 ELSE (CASE WHEN left(m[8], 1) = '-' THEN -1 ELSE 1 END) * (substr(m[8], 2, 2)::int * 60 + substr(m[8], 5, 2)::int) END`;
const SECONDS = `LEAST(COALESCE(${n(6)}, 0), 59) + COALESCE(substr(rpad(m[7], 3, '0'), 1, 3)::int, 0) / 1000.0`;
const INSTANT = `to_char(make_timestamp(${n(1)}, ${n(2)}, ${n(3)}, ${n(4)}, ${n(5)}, ${SECONDS}) - make_interval(mins => ${OFFSET}), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const T = `CASE WHEN m[2] IS NULL THEN m[1] || '-01-01' WHEN m[3] IS NULL THEN m[1] || '-' || m[2] || '-01' WHEN m[4] IS NULL THEN m[1] || '-' || m[2] || '-' || m[3] ELSE ${INSTANT} END`;
const PRECISION = `CASE WHEN m[2] IS NULL THEN 'year' WHEN m[3] IS NULL THEN 'month' WHEN m[4] IS NULL THEN 'day' ELSE 'instant' END`;

// OFFSET 0 stops PostgreSQL from inlining the inner select: `m` is used about 30 times, so without it the date regex ran about 30 times per row
// and a batch of 2000 patients needed 25 s for its time columns. Same values, one regex per row.
// One value (`out`) read from one JSON path; null unless the field is a JSON string holding a real date or time.
function parsed(column, path, out) {
  if (!COLUMN.test(column)) throw new Error('Invalid column name');
  if (!PATH.test(path)) throw new Error('Invalid field path');
  const at = `'{${path.split('.').join(',')}}'`;
  const text = `CASE WHEN jsonb_typeof(${column} #> ${at}) = 'string' THEN btrim(${column} #>> ${at}, E' \\t\\n\\r\\f\\x0b') END`;
  return `(SELECT CASE WHEN ${VALID} THEN ${out} END FROM (SELECT regexp_match(${text}, E'${RE.replace(/\\/g, '\\\\')}') AS m OFFSET 0) AS p)`;
}

// The four columns for one resource type, always in this order and all of type text.
function timeColumns(resourceType, column = 'json_content') {
  if (!Object.prototype.hasOwnProperty.call(PRIMARY, resourceType)) throw new Error('No time rule for this resource type');
  const def = PRIMARY[resourceType];
  const paths = def.kinds[def.primary];
  const ts = paths.map((p) => parsed(column, p, T));
  const first = (list) => (list.length === 1 ? list[0] : `COALESCE(${list.join(', ')})`);
  // t_end belongs to the path that gave t, and only a Period start has one.
  const ends = paths.map((p, i) => ({ t: ts[i], end: p.endsWith('.start') ? parsed(column, p.replace(/\.start$/, '.end'), T) : 'NULL' }));
  const tEnd = ends.every((e) => e.end === 'NULL') ? 'NULL::text'
    : `CASE ${ends.map((e) => `WHEN ${e.t} IS NOT NULL THEN ${e.end}`).join(' ')} END`;
  return [
    `${first(ts)} AS t`,
    `'${def.primary}'::text AS t_kind`,
    `${first(paths.map((p) => parsed(column, p, PRECISION)))} AS t_precision`,
    `${tEnd} AS t_end`
  ].join(',\n  ');
}

// The recorded time (when it was written down), kept apart from the clinical time t. Same parsing; null when the type has none.
function recordedColumn(resourceType, column = 'json_content') {
  if (!Object.prototype.hasOwnProperty.call(PRIMARY, resourceType)) throw new Error('No time rule for this resource type');
  const paths = PRIMARY[resourceType].kinds.recorded || [];
  const ts = paths.map((p) => parsed(column, p, T));
  return `${ts.length ? (ts.length === 1 ? ts[0] : `COALESCE(${ts.join(', ')})`) : 'NULL::text'} AS recorded`;
}

module.exports = { timeColumns, recordedColumn };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  for (const [type, def] of Object.entries(PRIMARY)) {
    const sql = timeColumns(type);
    assert.deepStrictEqual(sql.match(/AS (t|t_kind|t_precision|t_end)(?=,\n|$)/g), ['AS t', 'AS t_kind', 'AS t_precision', 'AS t_end'], type);
    assert.ok(sql.includes(`'${def.primary}'::text AS t_kind`), type);
    for (const p of def.kinds[def.primary]) assert.ok(sql.includes(`json_content #>> '{${p.split('.').join(',')}}'`), `${type} ${p}`);
    for (const [kind, paths] of Object.entries(def.kinds)) {
      if (kind !== def.primary) for (const p of paths) assert.ok(!sql.includes(`'{${p.split('.').join(',')}}'`), `${type} must not read ${p}`);
    }
    assert.ok(!/::(date|timestamp|timestamptz)\b/.test(sql), `${type} has an unguarded date cast`);
    assert.strictEqual(sql.split('(').length, sql.split(')').length, `${type} brackets`);
  }
  assert.ok(timeColumns('Encounter').includes("'{period,end}'"));
  assert.ok(timeColumns('Condition', 'd.json_content').includes('d.json_content #>>'));
  assert.throws(() => timeColumns('Patient'), /No time rule/);
  assert.throws(() => timeColumns('toString'), /No time rule/);
  assert.throws(() => timeColumns('Condition', 'x; DROP TABLE y'), /Invalid column/);
  console.log('cce-sql.js selftest: ok');
}
