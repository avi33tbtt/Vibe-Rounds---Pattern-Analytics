// Row Q3a tests: comparableGroup, the reference group of one patient (same sex and age band, optionally the same encounter band). In memory only.
// Run: node --test test/miner-patient-group.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../miner-patient');

const AS_OF = '2020-01-01';
const pt = (id, birth, gender, encounters) => ({ id, birth, gender, encounters });
const T = pt('t', '1950-05-05', 'Female', 4);                         // 69: "65 and over"; 4 encounters: "3 to 5"
const crowd = [pt('a', '1940-01-01', 'female', 1), pt('b', '1951-02-02', 'FEMALE', 4), pt('c', '1930-03-03', 'female', 8), pt('d', '1949-01-01', 'female', 3),
  pt('e', '1945-09-09', 'female', 2), pt('f', '1952-12-12', 'female', 5), pt('m', '1948-01-01', 'male', 4), pt('y', '1990-01-01', 'female', 4), pt('u', null, 'female', 4), pt('v', '1950-01-01', undefined, 4), T];
const OK = { as_of: AS_OF, min_reference: 5 };

test('same sex and age band; the target and other strata are out; patients with no age or sex are not guessed in', () => {
  const r = P.comparableGroup(T, crowd, OK, { mask: false });
  assert.deepStrictEqual(r.ids, ['a', 'b', 'c', 'd', 'e', 'f']);                      // m is male, y is 29, u has no birth date, v has no sex, t is the target
  assert.deepStrictEqual([r.status, r.stratum, r.size, r.scope, r.population_finding, r.result, r.kind], ['ok', 'female|65 and over', 6, 'patient', false, 'needs_investigation', 'comparable_group']);
});

test('match_encounters also needs the same encounter band: here only b and f (3 to 5 encounters) and d (3) remain, which is under 5', () => {
  const r = P.comparableGroup(T, crowd, { ...OK, match_encounters: true }, { mask: false });
  assert.deepStrictEqual([r.status, r.stratum, r.size, r.ids], ['insufficient_reference', 'female|65 and over|3 to 5', 3, ['b', 'd', 'f']]);
  assert.strictEqual(P.comparableGroup(T, crowd, { ...OK, match_encounters: true, min_reference: 3 }, { mask: false }).status, 'insufficient_reference');   // never under 5, whatever the parameter says
});

test('the minimum reference is never under 5; a group of exactly the minimum is enough', () => {
  const five = crowd.filter((x) => !['f'].includes(x.id));
  const r = P.comparableGroup(T, five, { ...OK, min_reference: 1 }, { mask: false });
  assert.deepStrictEqual([r.status, r.size, r.min_reference], ['ok', 5, 5]);
  assert.strictEqual(P.comparableGroup(T, five.filter((x) => x.id !== 'e'), OK, { mask: false }).status, 'insufficient_reference');
});

test('a target with no usable age, sex or encounter count has no stratum: nobody is guessed', () => {
  for (const x of [pt('t', null, 'female', 4), pt('t', '1950-01-01', null, 4), pt('t', '2030-01-01', 'female', 4)]) {
    const r = P.comparableGroup(x, crowd, OK, { mask: false });
    assert.deepStrictEqual([r.status, r.stratum, r.size], ['target_unknown', null, 0]);
  }
  assert.strictEqual(P.comparableGroup(pt('t', '1950-01-01', 'female'), crowd, { ...OK, match_encounters: true }, { mask: false }).status, 'target_unknown');
});

test('masked (default): size under 5 shows <5, no ids; owner view shows both; input unchanged', () => {
  const before = JSON.stringify(crowd);
  const m = P.comparableGroup(T, crowd, OK);
  assert.deepStrictEqual([m.masked, m.ids, m.size], [true, null, 6]);
  assert.deepStrictEqual([P.comparableGroup(T, crowd.slice(0, 3), OK).size, P.comparableGroup(T, crowd, OK, { mask: true }).ids], ['<5', null]);
  assert.strictEqual(P.comparableGroup(T, crowd, OK, { mask: false }).masked, false);
  assert.strictEqual(JSON.stringify(crowd), before);
});

test('bad input is refused', () => {
  assert.throws(() => P.comparableGroup({}, crowd, OK), /id/);
  assert.throws(() => P.comparableGroup(T, 'x', OK), /list/);
  assert.throws(() => P.comparableGroup(T, crowd, { ...OK, as_of: 'soon' }), /as_of/);
  assert.throws(() => P.comparableGroup(T, crowd, { ...OK, min_reference: 0 }), /min_reference/);
  assert.throws(() => P.comparableGroup(T, crowd, { ...OK, match_encounters: 'yes' }), /match_encounters/);
  assert.throws(() => P.comparableGroup(T, [crowd[0], crowd[0]], OK), /twice/);
});
