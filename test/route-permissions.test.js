// Row A3c tests: requiredPermission() for every route in PLAN.md section 10. Run: node --test test/route-permissions.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { auth } = require('../security.js');
const { can } = auth;
const { requiredPermission } = auth.pure;

// [method, path (no query string), expected permission]
const TABLE = [
  // import (admin only)
  ['POST', '/api/import/fhir', 'data:import'],
  ['POST', '/api/import', 'data:import'],
  ['GET', '/api/import/status', 'data:import'],
  // elements, runs, registry reads: base permission
  ['GET', '/api/elements', 'app:access'],
  ['GET', '/api/elements/labs', 'app:access'],
  ['GET', '/api/elements/missingness', 'app:access'],
  ['GET', '/api/elements/cases', 'app:access'],
  ['GET', '/api/explorer/patients', 'app:access'],
  ['GET', '/api/explorer/patient', 'app:access'],
  ['GET', '/api/elements/cascade-examples', 'app:access'],
  ['GET', '/api/runs', 'app:access'],
  ['GET', '/api/runs/r1', 'app:access'],
  ['GET', '/api/patterns', 'app:access'],
  ['GET', '/api/patterns/PAT-1', 'app:access'],
  // discovery, saving a candidate, revalidation
  ['POST', '/api/discover', 'patterns:run'],
  ['POST', '/api/discover/', 'patterns:run'],
  ['POST', '/api/discover/records', 'patterns:run'],
  ['POST', '/api/patterns', 'patterns:run'],
  ['POST', '/api/patterns/', 'patterns:run'],
  ['POST', '/api/revalidate', 'patterns:run'],
  // Test Your Cascade (N4)
  ['POST', '/api/cascade/test/start', 'patterns:run'],
  ['POST', '/api/cascade/save/start', 'patterns:run'],
  ['POST', '/api/cascade/save/start/', 'patterns:run'],
  ['POST', '/api/cascade/save', 'app:access'],              // the sync route is gone (PJ12d)
  ['POST', '/api/cascade/examples', 'app:access'],              // the sync route is gone (PJ12c)
  ['POST', '/api/cascade/rerun/start', 'patterns:run'],
  ['POST', '/api/cascade/rerun/start/', 'patterns:run'],
  ['POST', '/api/cascade/rerun', 'app:access'],              // no sync rerun route (N10)
  ['POST', '/api/cascade/report/start', 'patterns:run'],
  ['POST', '/api/cascade/report/start/', 'patterns:run'],
  ['POST', '/api/cascade/report', 'app:access'],              // no sync report route (N9b)
  ['POST', '/api/cascade/examples/start', 'patterns:examples'],
  ['POST', '/api/cascade/examples/start/', 'patterns:examples'],
  ['POST', '/api/cascade/test/start/', 'patterns:run'],
  ['POST', '/api/cascade/test', 'app:access'],              // the sync route is gone (PJ12a)
  ['GET', '/api/cascade/test', 'app:access'],
  ['POST', '/api/cascade/tests', 'app:access'],
  // AI review (any method on any ai-* route)
  ['POST', '/api/patterns/PAT-1/ai-preview', 'patterns:ai-review'],
  ['POST', '/api/patterns/PAT-1/ai-result', 'patterns:ai-review'],
  ['GET', '/api/patterns/PAT-1/ai-preview', 'patterns:ai-review'],
  // human review: read for all, anything else needs patterns:review
  ['GET', '/api/patterns/PAT-1/human-review', 'app:access'],
  ['POST', '/api/patterns/PAT-1/human-review', 'patterns:review'],
  ['DELETE', '/api/patterns/PAT-1/human-review', 'patterns:review'],
  // relations graph
  ['GET', '/api/relations', 'app:access'],
  ['GET', '/api/relations/7', 'app:access'],
  ['POST', '/api/relations', 'patterns:review'],
  ['DELETE', '/api/relations/7', 'patterns:review'],
  // packages: aggregate vs cases
  ['POST', '/api/packages', 'patterns:share'],
  ['GET', '/api/packages/p1', 'patterns:share'],
  ['POST', '/api/packages/cases', 'patterns:share-cases'],
  ['POST', '/api/packages/cases/', 'patterns:share-cases'],
  ['GET', '/api/packages/cases/p1', 'patterns:share-cases'],
  // external evaluation
  ['GET', '/api/external-evals', 'app:access'],
  ['POST', '/api/external-evals', 'patterns:external-eval'],
  // audit log
  ['GET', '/api/audit', 'audit:read'],
  ['GET', '/api/audit/verify', 'audit:read'],
  ['POST', '/api/audit/export', 'audit:read'],
  // unlisted /api routes stay at the base permission; near misses are not caught by a longer rule
  ['PUT', '/api/patterns/PAT-1', 'app:access'],
  ['GET', '/api/auditing', 'app:access'],
  ['GET', '/api/packagesx', 'app:access'],
  ['POST', '/api/discoverx', 'app:access'],
  ['POST', '/api/importer', 'app:access'],
  // the cohort app's routes are gone, so none of them carries a special permission here
  ['POST', '/api/import-fhir', 'app:access'],
  ['POST', '/api/init-schema', 'app:access'],
  ['DELETE', '/api/batches/b1', 'app:access'],
  ['POST', '/api/patterns/PAT-1/status', 'app:access'],
  ['POST', '/api/patterns/PAT-1/certainty', 'app:access'],
  ['GET', '/api/market/items', 'app:access']
];

// Which roles hold each permission (PD-18). Everything else is admin only.
const HOLDERS = {
  'app:access': ['admin', 'reviewer', 'user'],
  'patterns:run': ['admin', 'reviewer'],
  'patterns:ai-review': ['admin', 'reviewer'],
  'patterns:review': ['admin', 'reviewer'],
  'patterns:examples': ['admin'],
  'patterns:share': ['admin'],
  'patterns:share-cases': ['admin'],
  'patterns:external-eval': ['admin'],
  'data:import': ['admin'],
  'audit:read': ['admin']
};

test('requiredPermission matches the table for every route', () => {
  for (const [m, p, want] of TABLE) assert.strictEqual(requiredPermission(m, p), want, `${m} ${p}`);
});

test('every permission in the table is one this app defines', () => {
  for (const [m, p, want] of TABLE) assert.ok(want in HOLDERS, `${m} ${p} -> ${want}`);
});

test('each route is allowed to exactly the roles that hold its permission', () => {
  for (const [m, p] of TABLE) {
    const need = requiredPermission(m, p);
    const allowed = ['admin', 'reviewer', 'user'].filter((r) => can({ role: r }, need));
    assert.deepStrictEqual(allowed, HOLDERS[need], `${m} ${p} (${need})`);
  }
});

test('a reviewer cannot reach import, sharing, external evaluation or the audit log', () => {
  const reviewer = { role: 'reviewer' };
  for (const [m, p] of [['POST', '/api/import/fhir'], ['POST', '/api/packages'], ['POST', '/api/packages/cases'], ['POST', '/api/external-evals'], ['GET', '/api/audit']]) {
    assert.ok(!can(reviewer, requiredPermission(m, p)), `${m} ${p}`);
  }
});

test('a plain user can read but cannot start runs, review, or change the relations graph', () => {
  const user = { role: 'user' };
  for (const [m, p] of [['GET', '/api/patterns'], ['GET', '/api/runs'], ['GET', '/api/relations'], ['GET', '/api/external-evals']]) assert.ok(can(user, requiredPermission(m, p)), `${m} ${p}`);
  for (const [m, p] of [['POST', '/api/discover'], ['POST', '/api/patterns'], ['POST', '/api/revalidate'], ['POST', '/api/patterns/PAT-1/human-review'], ['POST', '/api/patterns/PAT-1/ai-preview'], ['POST', '/api/relations']]) assert.ok(!can(user, requiredPermission(m, p)), `${m} ${p}`);
});
