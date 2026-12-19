// Row A3d tests: the audit rule tables (RULES, BODY_KEYS, CAPTURE). Run: node --test test/audit-rules.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { audit } = require('../security.js');
const { classify } = audit.pure;

// [method, path, action, category, target]
const TABLE = [
  ['GET', '/api/audit/export.csv', 'audit.export', 'security', null],
  ['GET', '/api/audit/verify', 'audit.verify', 'security', null],
  ['GET', '/api/audit', 'audit.view', 'security', null],
  ['GET', '/api/audit/facets', 'audit.view', 'security', null],
  ['GET', '/api/elements', 'elements.view', 'data', null],
  ['GET', '/api/elements/batches', 'elements.view', 'data', null],
  ['GET', '/api/elements/labs', 'elements.view', 'data', null],
  ['GET', '/api/elements/missingness', 'elements.view', 'data', null],
  ['GET', '/api/elements/cases', 'elements.view', 'data', null],
  ['GET', '/api/elements/cascade-examples', 'elements.view', 'data', null],
  ['GET', '/api/explorer/patients', 'explorer.view', 'data', null],
  ['GET', '/api/explorer/patient', 'explorer.view', 'data', null],
  ['POST', '/api/import/fhir', 'data.import', 'data', 'fhir'],
  ['POST', '/api/import', 'data.import', 'data', null],
  ['POST', '/api/cascade/test/start', 'cascade.test.start', 'pattern', null],
  ['POST', '/api/cascade/save/start', 'cascade.save.start', 'pattern', null],
  ['POST', '/api/cascade/rerun/start', 'cascade.rerun.start', 'pattern', null],
  ['POST', '/api/cascade/report/start', 'cascade.report.start', 'pattern', null],
  ['POST', '/api/cascade/examples/start', 'cascade.examples.start', 'pattern', null],
  ['POST', '/api/discover', 'pattern.run', 'pattern', null],
  ['POST', '/api/discover/records', 'pattern.records', 'pattern', null],
  ['GET', '/api/runs', 'run.list', 'pattern', null],
  ['GET', '/api/runs/7', 'run.view', 'pattern', '7'],
  ['POST', '/api/revalidate', 'pattern.revalidate', 'pattern', null],
  ['POST', '/api/patterns', 'pattern.save', 'pattern', null],
  ['POST', '/api/patterns/', 'pattern.save', 'pattern', null],
  ['GET', '/api/patterns', 'pattern.list', 'pattern', null],
  ['GET', '/api/patterns/PAT-000001', 'pattern.view', 'pattern', 'PAT-000001'],
  ['POST', '/api/patterns/PAT-1/ai-preview', 'pattern.review.ai', 'external', 'PAT-1'],
  ['POST', '/api/patterns/PAT-1/ai-result', 'pattern.review.ai', 'pattern', 'PAT-1'],
  ['POST', '/api/patterns/PAT-1/human-review', 'pattern.review.human', 'pattern', 'PAT-1'],
  ['POST', '/api/relations', 'relation.change', 'pattern', null],
  ['PUT', '/api/relations/7', 'relation.change', 'pattern', '7'],
  ['DELETE', '/api/relations/7', 'relation.change', 'pattern', '7'],
  ['POST', '/api/packages', 'package.export', 'sharing', null],
  ['GET', '/api/packages/p1', 'package.export', 'sharing', 'p1'],
  ['POST', '/api/packages/cases', 'package.export.cases', 'phi', null],
  ['GET', '/api/packages/cases/p1', 'package.export.cases', 'phi', 'p1'],
  ['POST', '/api/external-evals', 'eval.record', 'pattern', null]
];

test('classify names the action, category and target of every audited route', () => {
  for (const [m, p, action, category, target] of TABLE) {
    const c = classify(m, p);
    assert.ok(c && !c.ignore, `${m} ${p}`);
    assert.deepStrictEqual([c.action, c.category, c.target], [action, category, target], `${m} ${p}`);
  }
});

test('every action the row names has a rule', () => {
  const have = new Set(TABLE.map((r) => r[2]));
  for (const a of ['pattern.run', 'pattern.records', 'pattern.review.ai', 'pattern.review.human', 'pattern.revalidate', 'package.export', 'package.export.cases', 'eval.record', 'data.import', 'audit.view', 'audit.verify']) {
    assert.ok(have.has(a), a);
  }
});

test('reads that are not exports are not audited by a rule, and cohort routes are gone', () => {
  for (const [m, p] of [['GET', '/api/relations'], ['GET', '/api/external-evals'],
    ['POST', '/api/import-fhir'], ['DELETE', '/api/batches/b1'], ['POST', '/api/pbuilder/run'], ['POST', '/api/analytics/custom/run'], ['POST', '/api/patterns/PAT-1/status'], ['POST', '/api/market/install']]) {
    assert.strictEqual(classify(m, p), null, `${m} ${p}`);
  }
  assert.ok(classify('GET', '/api/packages/cases').ignore, 'a case-package listing is not an export');
});

test('a case package is never classified as an aggregate package', () => {
  assert.strictEqual(classify('POST', '/api/packages/cases').action, 'package.export.cases');
  assert.strictEqual(classify('GET', '/api/packages/cases/x1').action, 'package.export.cases');
});

test('rules capture nothing from the body beyond BODY_KEYS: no SQL, text or patient fields', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'security.js'), 'utf8');
  const keys = JSON.parse(src.match(/^const BODY_KEYS = (\[[^\]]*\])/m)[1].replace(/'/g, '"'));
  assert.deepStrictEqual(keys, ['batchId', 'runId', 'patternId', 'version', 'mode', 'decision', 'count']);
  for (const bad of ['name', 'note', 'notes', 'comment', 'question', 'sql', 'criteria_sql', 'patientId', 'patient', 'bundle', 'cohortId', 'maxPatients']) assert.ok(!keys.includes(bad), bad);
  assert.match(src, /^const CAPTURE = \{\};/m, 'CAPTURE is empty until a row adds a counts-and-ids entry');
  assert.ok(!/capture: '/.test(src.slice(src.indexOf('const RULES = ['), src.indexOf('const BODY_KEYS'))), 'no rule uses a capture');
});
