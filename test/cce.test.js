// Rows B5b to B5d tests: SQL text of the element view. No database. Run: node --test test/cce.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('../cce');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cce.js'), '--selftest']).toString(), /selftest: ok/);
});

test('Condition part reads the batch table and refuses a bad batch id', () => {
  assert.ok(C.conditionSql('b1').includes('FROM fhir_diagnosis_b1'));
  assert.throws(() => C.conditionSql('b1; DROP'));
});

test('Observation part has the value columns and leaves flag null', () => {
  const sql = C.observationSql('b1');
  assert.ok(sql.includes("'{valueQuantity,value}'") && sql.includes('NULL::text AS flag'));
});

test('the view joins all parts over one batch', () => {
  const sql = C.viewSql('b1');
  for (const t of ['diagnosis', 'observation', 'encounter', 'medication', 'procedure', 'immunization', 'allergy']) assert.ok(sql.includes(`FROM fhir_${t}_b1`), t);
});

test('each medication type keeps its own rows and time kind', () => {
  assert.ok(C.medicationRequestSql('b1').endsWith("WHERE fhir_resource_type = 'MedicationRequest'"));
  assert.ok(C.medicationRequestSql('b1').includes("'recorded'::text AS t_kind"));
  assert.ok(C.medicationStatementSql('b1').includes("'effective'::text AS t_kind"));
});

test('Observation components get their own rows with the parent time', () => {
  const sql = C.componentSql('b1');
  assert.ok(sql.includes('jsonb_array_elements') && sql.includes("c.item #>> '{code,coding,0,code}'"));
  assert.ok(C.viewSql('b1').includes('AS c(item)'));
});
