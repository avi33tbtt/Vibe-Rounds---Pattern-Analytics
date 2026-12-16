// Row A3b tests: PD-18 permissions in ROLES. Run: node --test test/roles.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { auth } = require('../security.js');
const { can, ROLES } = auth;

const NEW_PERMISSIONS = ['patterns:run', 'patterns:ai-review', 'patterns:share', 'patterns:share-cases', 'patterns:external-eval'];
const admin = { role: 'admin' };
const reviewer = { role: 'reviewer' };
const plain = { role: 'user' };

test('admin holds every PD-18 permission', () => {
  for (const p of NEW_PERMISSIONS) assert.ok(can(admin, p), p);
});

test('reviewer can review, run discovery and request AI review, and nothing more', () => {
  for (const p of ['app:access', 'patterns:review', 'patterns:run', 'patterns:ai-review']) assert.ok(can(reviewer, p), p);
  for (const p of ['patterns:share', 'patterns:share-cases', 'patterns:external-eval', 'audit:read', 'data:import', 'data:delete']) {
    assert.ok(!can(reviewer, p), 'reviewer must not hold ' + p);
  }
});

test('plain user has the base permission only', () => {
  assert.ok(can(plain, 'app:access'));
  for (const p of ['patterns:review', ...NEW_PERMISSIONS, 'audit:read']) assert.ok(!can(plain, p), 'user must not hold ' + p);
  assert.deepStrictEqual(ROLES.user.permissions, ['app:access']);
});

test('sharing, case sharing and external evaluation are admin only', () => {
  const holders = (p) => Object.keys(ROLES).filter((r) => can({ role: r }, p));
  for (const p of ['patterns:share', 'patterns:share-cases', 'patterns:external-eval']) assert.deepStrictEqual(holders(p), ['admin'], p);
});

test('unknown, removed or missing roles get nothing', () => {
  for (const u of [{ role: 'nope' }, { role: 'viewer' }, {}, null, undefined]) {
    for (const p of ['app:access', ...NEW_PERMISSIONS]) assert.ok(!can(u, p));
  }
});
