// VibeRounds Pattern Analytics: the elements of one batch with duplicates counted once (row M3, CS2 counting rules).
// cce_<batch> keeps every stored original; this query is what counting reads. Only the checked batch suffix goes into SQL.
// Duplicate: same patient, resource type, system, code, clinical time (and precision), value and unit. Entered-in-error
// copies never merge with valid ones. Without a known patient, code or time nothing can be called a duplicate, so
// those rows stay apart. Each result row is one of the originals plus `copies` and `source_refs` (all of them).
// DiagnosticReport: not imported (docs/CASCADE-REUSE.md), so its results count once, as their Observations.
// Self-test: node cce-events.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');

const KEY = ['e.patient', 'e.resource', 'e.system', 'e.code', 'e.t', 'e.t_precision', 'e.value_num', 'e.unit', 'e.value_code',
  `(e.status IS NOT DISTINCT FROM 'entered-in-error')`,
  // text and yes/no results are not columns of the view, so they are read from the stored resource
  `(o.json_content ->> 'valueString')`, `(o.json_content ->> 'valueBoolean')`,
  `(CASE WHEN e.patient IS NULL OR e.patient = 'unknown' OR e.code IS NULL OR e.t IS NULL THEN e.source_ref END)`].join(', ');

function eventsSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT DISTINCT ON (${KEY}) e.*,
  count(*) OVER w AS copies, array_agg(e.source_ref) OVER w AS source_refs
FROM cce_${batch} e
LEFT JOIN fhir_observation_${batch} o ON e.resource = 'Observation' AND o.fhir_resource_id = e.source_ref
WINDOW w AS (PARTITION BY ${KEY})
ORDER BY ${KEY}, e.encounter NULLS LAST, e.source_ref`;
}

module.exports = { eventsSql };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.ok(eventsSql('demo').includes('FROM cce_demo e'));
  assert.throws(() => eventsSql('x;'), /Invalid batch/);
  console.log('cce-events.js selftest: ok');
}
