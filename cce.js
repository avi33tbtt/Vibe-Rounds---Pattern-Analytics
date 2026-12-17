// VibeRounds Pattern Analytics: the Contextual Clinical Element view cce_<batch>, (rows B5b to B5d and B6, plan 5.1).
// SQL text only, no database here. The only thing put into the SQL is a checked batch suffix; no data values.
// system and code are the first coding, as the importer stores them. A missing value stays null.
// Self-test: node cce.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { timeColumns, recordedColumn } = require('./cce-sql');

// Every part gives exactly these columns in this order (t .. t_end and recorded come from cce-sql.js). The start and end of
// an element are t and t_end. New columns go at the end, so CREATE OR REPLACE VIEW still works on an older view.
const PART_COLUMNS = Object.freeze(['patient', 'encounter', 'resource', 'system', 'code', 'display',
  'value_num', 'unit', 'value_code', 'flag', 't', 't_kind', 't_precision', 't_end', 'source_ref',
  'family', 'path', 'status', 'recorded', 'ref_low', 'ref_high', 'ref_unit', 'source_flag']);
const COLUMNS = Object.freeze([...PART_COLUMNS, 'quality']);   // quality is worked out once, over all parts

const FAMILY = Object.freeze({ Condition: 'condition', Observation: 'observation', Encounter: 'encounter',
  MedicationRequest: 'medication', MedicationStatement: 'medication', Procedure: 'procedure',
  Immunization: 'immunization', AllergyIntolerance: 'allergy' });

const json = (path) => `json_content #>> '{${path}}'`;
const ENCOUNTER_REF = `regexp_replace(${json('encounter,reference')}, '^(urn:uuid:|Encounter/)', '')`;
const NONE = { value_num: 'NULL::numeric', unit: 'NULL::text', value_code: 'NULL::text',
  ref_low: 'NULL::numeric', ref_high: 'NULL::numeric', ref_unit: 'NULL::text', source_flag: 'NULL::text' };

function part(table, type, batch, over) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const col = {
    patient: 'patient_id::text', encounter: ENCOUNTER_REF, resource: `'${type}'::text`,
    system: json('code,coding,0,system'), code: json('code,coding,0,code'),
    display: `COALESCE(${json('code,coding,0,display')}, ${json('code,text')})`,
    ...NONE, flag: 'NULL::text', source_ref: 'fhir_resource_id::text',
    family: `'${FAMILY[type]}'::text`, path: `'${type}.code'::text`, status: json('status'), ...over
  };
  // timeColumns and recordedColumn carry their own AS names
  const list = PART_COLUMNS.filter((c) => !/^t(_|$)/.test(c)).map((c) => (c === 'recorded' ? recordedColumn(type) : `${col[c]} AS ${c}`));
  list.splice(PART_COLUMNS.indexOf('t'), 0, timeColumns(type));
  return `SELECT\n  ${list.join(',\n  ')}\nFROM ${table}_${batch}`;
}

const CLINICAL_STATUS = json('clinicalStatus,coding,0,code');
const conditionSql = (batch) => part('fhir_diagnosis', 'Condition', batch, { status: CLINICAL_STATUS });
// A number only when the JSON holds a number; text such as "high" or "12" is not turned into one.
const numberAt = (path) => `CASE WHEN jsonb_typeof(json_content #> '{${path}}') = 'number' THEN (${json(path)})::numeric END`;
// A reference range is taken only when the first one is plain: one limited by age or group does not fit every patient.
const rangeAt = (col, value) => `CASE WHEN (${col} #> '{referenceRange,0,age}') IS NULL AND (${col} #> '{referenceRange,0,appliesTo}') IS NULL`
  + ` AND (${col} #> '{referenceRange,0,type}') IS NULL THEN ${value} END`;
const observationSql = (batch) => part('fhir_observation', 'Observation', batch, {
  value_num: `COALESCE(${numberAt('valueQuantity,value')}, ${numberAt('valueInteger')})`,
  unit: `COALESCE(${json('valueQuantity,unit')}, ${json('valueQuantity,code')})`,
  value_code: json('valueCodeableConcept,coding,0,code'),
  ref_low: rangeAt('json_content', numberAt('referenceRange,0,low,value')),
  ref_high: rangeAt('json_content', numberAt('referenceRange,0,high,value')),
  ref_unit: rangeAt('json_content', `COALESCE(${json('referenceRange,0,low,unit')}, ${json('referenceRange,0,high,unit')})`),
  source_flag: json('interpretation,0,coding,0,code')
});

// Each component of an Observation (systolic and diastolic blood pressure) is its own element. It has its own code and
// value; patient, encounter, time and source_ref are the parent's. The parent row from observationSql stays.
const COMPONENTS = `CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(json_content -> 'component') = 'array'`
  + ` THEN json_content -> 'component' ELSE '[]'::jsonb END) AS c(item)`;
const item = (path) => `c.item #>> '{${path}}'`;
const itemNumber = (path) => `CASE WHEN jsonb_typeof(c.item #> '{${path}}') = 'number' THEN (${item(path)})::numeric END`;
const componentSql = (batch) => `${part('fhir_observation', 'Observation', batch, {
  system: item('code,coding,0,system'), code: item('code,coding,0,code'),
  display: `COALESCE(${item('code,coding,0,display')}, ${item('code,text')})`,
  value_num: `COALESCE(${itemNumber('valueQuantity,value')}, ${itemNumber('valueInteger')})`,
  unit: `COALESCE(${item('valueQuantity,unit')}, ${item('valueQuantity,code')})`,
  value_code: item('valueCodeableConcept,coding,0,code'),
  ref_low: rangeAt('c.item', itemNumber('referenceRange,0,low,value')),
  ref_high: rangeAt('c.item', itemNumber('referenceRange,0,high,value')),
  ref_unit: rangeAt('c.item', `COALESCE(${item('referenceRange,0,low,unit')}, ${item('referenceRange,0,high,unit')})`),
  source_flag: item('interpretation,0,coding,0,code'),
  path: `'Observation.component.code'::text`
})}\n${COMPONENTS}`;

// An Encounter is its own encounter; its code is the class.
const encounterSql = (batch) => part('fhir_encounter', 'Encounter', batch, {
  encounter: 'fhir_resource_id::text',
  system: json('class,system'), code: json('class,code'), display: json('class,display'),
  path: `'Encounter.class'::text`
});

// fhir_medication holds both types, and each has its own time rule, so each gets its own part.
const medication = (type, over) => (batch) => `${part('fhir_medication', type, batch, {
  system: json('medicationCodeableConcept,coding,0,system'), code: json('medicationCodeableConcept,coding,0,code'),
  display: `COALESCE(${json('medicationCodeableConcept,coding,0,display')}, ${json('medicationCodeableConcept,text')})`,
  path: `'${type}.medicationCodeableConcept'::text`,
  ...over
})}\nWHERE fhir_resource_type = '${type}'`;
const medicationRequestSql = medication('MedicationRequest');
const medicationStatementSql = medication('MedicationStatement', {   // R4 names the encounter `context` here
  encounter: ENCOUNTER_REF.replace('{encounter,reference}', '{context,reference}')
});
const procedureSql = (batch) => part('fhir_procedure', 'Procedure', batch);
const immunizationSql = (batch) => part('fhir_immunization', 'Immunization', batch, {
  system: json('vaccineCode,coding,0,system'), code: json('vaccineCode,coding,0,code'),
  display: `COALESCE(${json('vaccineCode,coding,0,display')}, ${json('vaccineCode,text')})`,
  path: `'Immunization.vaccineCode'::text`
});
// The importer leaves urn:uuid: on an allergy's patient id, so it is removed here to match the other parts.
const allergySql = (batch) => part('fhir_allergy', 'AllergyIntolerance', batch, {
  patient: `regexp_replace(patient_id, '^urn:uuid:', '')`, status: CLINICAL_STATUS
});

// Data-quality flags of one element. A flagged row is kept: later steps decide whether to count it.
const blank = (c) => `NULLIF(btrim(${c}), '') IS NULL`;
const QUALITY = `array_remove(ARRAY[
  CASE WHEN ${blank('patient')} OR patient = 'unknown' THEN 'no_patient' END,
  CASE WHEN ${blank('code')} THEN 'no_code' END,
  CASE WHEN ${blank('system')} THEN 'no_system' END,
  CASE WHEN t IS NULL THEN 'no_time' END,
  CASE WHEN t_precision IN ('year', 'month') THEN 'coarse_time' END,
  CASE WHEN value_num IS NOT NULL AND ${blank('unit')} THEN 'no_unit' END,
  CASE WHEN status = 'entered-in-error' THEN 'entered_in_error' END
], NULL) AS quality`;

// Columns are only ever added at the end, so CREATE OR REPLACE VIEW keeps working.
const PARTS = [conditionSql, observationSql, componentSql, encounterSql, medicationRequestSql, medicationStatementSql,
  procedureSql, immunizationSql, allergySql];
function viewSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `CREATE OR REPLACE VIEW cce_${batch} AS\nSELECT u.*, ${QUALITY}\nFROM (\n${PARTS.map((p) => p(batch)).join('\nUNION ALL\n')}\n) AS u;`;
}

module.exports = { COLUMNS, conditionSql, observationSql, componentSql, encounterSql, medicationRequestSql,
  medicationStatementSql, procedureSql, immunizationSql, allergySql, viewSql };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const names = (sql) => sql.match(/AS (\w+)(?=,\n|\nFROM)/g).map((s) => s.slice(3));
  assert.deepStrictEqual(names(conditionSql('demo')), [...PART_COLUMNS]);
  assert.ok(conditionSql('demo').endsWith('FROM fhir_diagnosis_demo'));
  for (const bad of ['', 'A', 'a b', 'x;drop', 'a'.repeat(31), null]) assert.throws(() => conditionSql(bad), /Invalid batch/, String(bad));
  assert.deepStrictEqual(names(observationSql('demo')), [...PART_COLUMNS]);
  assert.ok(observationSql('demo').endsWith('FROM fhir_observation_demo'));
  assert.throws(() => observationSql('x y'), /Invalid batch/);
  assert.deepStrictEqual(names(componentSql('demo').split('\nCROSS JOIN ')[0]), [...PART_COLUMNS]);
  assert.throws(() => componentSql('x y'), /Invalid batch/);
  assert.deepStrictEqual(names(encounterSql('demo')), [...PART_COLUMNS]);
  for (const f of [medicationRequestSql, medicationStatementSql, procedureSql, immunizationSql, allergySql]) {
    assert.deepStrictEqual(names(f('demo').split('\nWHERE ')[0]), [...PART_COLUMNS]);
    assert.throws(() => f('x y'), /Invalid batch/);
  }
  const view = viewSql('demo');
  assert.ok(view.startsWith('CREATE OR REPLACE VIEW cce_demo AS\n'));
  assert.strictEqual(view.split('\nUNION ALL\n').length, 9);
  assert.throws(() => viewSql('demo; --'), /Invalid batch/);
  console.log('cce.js selftest: ok');
}
