// VibeRounds Pattern Analytics: pattern definition (row C2, PD-4, plan 5.2 and CS4). Pure functions, no database.
// A definition is canonical JSON: defaults filled in, unknown keys refused, keys sorted, no spaces. definition_hash = SHA-256 of that text.
// Same meaning -> same hash. Any change to codes, time rule, scope or parameters -> a different hash (the caller then makes a new version).
// The title is not part of a definition. Thresholds are demo values kept here as defaults and stored with every definition, never hard-coded elsewhere.
// Self-test: node pattern-def.js --selftest
'use strict';
const crypto = require('crypto');
const { windowOf } = require('./cascade-time');

const SCHEMA_VERSION = 1;
const KINDS = Object.freeze(['association', 'sequence', 'temporal', 'anomaly']);
const DEFAULT_PARAMS = Object.freeze({ min_exposed: 20, min_cell: 5, q_max: 0.05, lift_min: 1.5, lift_max: 0.67, min_usable_time_share: 0.7 });
const SEX = ['female', 'male', 'other', 'unknown'];
const VALUE_OPS = ['<', '<=', '>', '>=', '=', '!='];

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const isInt = (x, lo) => Number.isInteger(x) && x >= lo;

// sorted keys, no whitespace; undefined fields are dropped; NaN and Infinity are refused
function canonicalize(v) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('numbers must be finite'); return JSON.stringify(v); }
  if (Array.isArray(v)) return `[${v.map((x) => canonicalize(x === undefined ? null : x)).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(v[k])}`).join(',')}}`;
  throw new Error(`cannot canonicalize ${typeof v}`);
}

function checkKeys(o, allowed, where, errs) { for (const k of Object.keys(o)) if (!allowed.includes(k)) errs.push(`${where}: unknown field "${k}"`); }

// element: { system, code, value_rule?: { op, value, unit }, min_episodes? }. Codes are compared inside one system (plan 5.1).
function checkElement(e, where, errs) {
  if (!isObj(e)) { errs.push(`${where}: must be an object`); return; }
  checkKeys(e, ['system', 'code', 'value_rule', 'min_episodes'], where, errs);
  if (!isStr(e.system)) errs.push(`${where}: system is required`);
  if (!isStr(e.code)) errs.push(`${where}: code is required`);
  if (e.min_episodes !== undefined && !isInt(e.min_episodes, 1)) errs.push(`${where}: min_episodes must be a whole number, 1 or more`);
  if (e.value_rule !== undefined) {
    const v = e.value_rule;
    if (!isObj(v)) errs.push(`${where}: value_rule must be an object`);
    else {
      checkKeys(v, ['op', 'value', 'unit'], `${where}.value_rule`, errs);
      if (!VALUE_OPS.includes(v.op)) errs.push(`${where}.value_rule: op must be one of ${VALUE_OPS.join(' ')}`);
      if (typeof v.value !== 'number' || !Number.isFinite(v.value)) errs.push(`${where}.value_rule: value must be a number`);
      if (!isStr(v.unit)) errs.push(`${where}.value_rule: unit is required (HbA1c 6.5% and 12% are different values; a value never travels without its unit)`);
    }
  }
}
function checkWindow(w, where, errs, optional) {
  if (w === undefined) { if (!optional) errs.push(`${where}: window is required`); return; }
  try { windowOf(w); } catch (e) { errs.push(`${where}: ${e.message}`); }
}

// Returns { ok, errors, definition } where definition is the normalized form (defaults filled) when ok.
function validate(def) {
  const errs = [];
  if (!isObj(def)) return { ok: false, errors: ['definition must be an object'], definition: null };
  const kind = def.kind;
  if (!KINDS.includes(kind)) return { ok: false, errors: [`kind must be one of ${KINDS.join(', ')}`], definition: null };
  const KIND_KEYS = { association: ['a', 'b', 'window'], sequence: ['steps', 'window', 'max_gap_days'], temporal: ['anchor', 'measure', 'pre_days', 'post_days'], anomaly: ['mode', 'elements'] };
  checkKeys(def, ['schema_version', 'kind', 'scope', 'parameters', ...KIND_KEYS[kind]], 'definition', errs);
  if (def.schema_version !== undefined && def.schema_version !== SCHEMA_VERSION) errs.push(`schema_version must be ${SCHEMA_VERSION}`);

  const scope = def.scope === undefined ? {} : def.scope;       // cohort filter: batches are chosen per run, not stored here
  if (!isObj(scope)) errs.push('scope must be an object');
  else {
    checkKeys(scope, ['age_min', 'age_max', 'sex', 'require'], 'scope', errs);
    if (scope.require !== undefined) {   // cohort: patients who have all of these elements (e.g. diabetes)
      if (!Array.isArray(scope.require) || scope.require.length < 1 || scope.require.length > 3) errs.push('scope.require must be a list of 1 to 3 elements');
      else scope.require.forEach((x, i) => checkElement(x, `scope.require[${i}]`, errs));
    }
    for (const k of ['age_min', 'age_max']) if (scope[k] !== undefined && !isInt(scope[k], 0)) errs.push(`scope.${k} must be a whole number, 0 or more`);
    if (isInt(scope.age_min, 0) && isInt(scope.age_max, 0) && scope.age_min > scope.age_max) errs.push('scope: age_min is above age_max');
    if (scope.sex !== undefined && !SEX.includes(scope.sex)) errs.push(`scope.sex must be one of ${SEX.join(', ')}`);
  }
  const params = { ...DEFAULT_PARAMS, ...(isObj(def.parameters) ? def.parameters : {}) };
  if (def.parameters !== undefined && !isObj(def.parameters)) errs.push('parameters must be an object');
  else if (def.parameters) checkKeys(def.parameters, Object.keys(DEFAULT_PARAMS), 'parameters', errs);
  for (const k of ['min_exposed', 'min_cell']) if (!isInt(params[k], 1)) errs.push(`parameters.${k} must be a whole number, 1 or more`);
  for (const k of ['q_max', 'min_usable_time_share']) if (!(typeof params[k] === 'number' && params[k] > 0 && params[k] <= 1)) errs.push(`parameters.${k} must be above 0 and at most 1`);
  if (!(typeof params.lift_min === 'number' && params.lift_min > 1)) errs.push('parameters.lift_min must be above 1');
  if (!(typeof params.lift_max === 'number' && params.lift_max > 0 && params.lift_max < 1)) errs.push('parameters.lift_max must be between 0 and 1');

  if (kind === 'association') { checkElement(def.a, 'a', errs); checkElement(def.b, 'b', errs); checkWindow(def.window, 'window', errs, true); }
  if (kind === 'sequence') {
    if (!Array.isArray(def.steps) || def.steps.length < 2 || def.steps.length > 4) errs.push('steps must be a list of 2 to 4 elements');
    else def.steps.forEach((s, i) => checkElement(s, `steps[${i}]`, errs));
    checkWindow(def.window, 'window', errs, false);
    if (def.max_gap_days !== undefined && !isInt(def.max_gap_days, 0)) errs.push('max_gap_days must be a whole number, 0 or more');
  }
  if (kind === 'temporal') {
    checkElement(def.anchor, 'anchor', errs); checkElement(def.measure, 'measure', errs);
    for (const k of ['pre_days', 'post_days']) if (!isInt(def[k], 1)) errs.push(`${k} must be a whole number, 1 or more`);
  }
  if (kind === 'anomaly') {
    if (!['pair', 'patient'].includes(def.mode)) errs.push('mode must be pair or patient');
    if (def.elements !== undefined) { if (!Array.isArray(def.elements)) errs.push('elements must be a list'); else def.elements.forEach((s, i) => checkElement(s, `elements[${i}]`, errs)); }
  }
  if (errs.length) return { ok: false, errors: errs, definition: null };
  const definition = JSON.parse(JSON.stringify({ ...def, schema_version: SCHEMA_VERSION, scope, parameters: params }));
  return { ok: true, errors: [], definition };
}

function definitionHash(def) {
  const v = validate(def);
  if (!v.ok) throw new Error(`invalid definition: ${v.errors.join('; ')}`);
  return crypto.createHash('sha256').update(canonicalize(v.definition), 'utf8').digest('hex');
}

module.exports = { SCHEMA_VERSION, KINDS, DEFAULT_PARAMS, canonicalize, validate, definitionHash };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const S = 'http://snomed.info/sct';
  const el = (code, more) => ({ system: S, code, ...more });
  const assoc = { kind: 'association', a: el('44054006'), b: { system: 'http://loinc.org', code: '4548-4' } };
  assert.strictEqual(canonicalize({ b: 1, a: [2, { d: 1, c: undefined }] }), '{"a":[2,{"d":1}],"b":1}');
  assert.throws(() => canonicalize({ x: NaN }));
  // same meaning, same hash: key order, explicit defaults
  const h = definitionHash(assoc);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.strictEqual(definitionHash({ b: assoc.b, a: assoc.a, kind: 'association', parameters: { ...DEFAULT_PARAMS }, scope: {}, schema_version: 1 }), h);
  // any change to codes, scope, time rule or parameters gives another hash
  assert.notStrictEqual(definitionHash({ ...assoc, b: { ...assoc.b, code: '4548-5' } }), h);
  assert.notStrictEqual(definitionHash({ ...assoc, scope: { sex: 'male' } }), h);
  assert.notStrictEqual(definitionHash({ ...assoc, window: 'd90' }), h);
  assert.notStrictEqual(definitionHash({ ...assoc, parameters: { min_exposed: 30 } }), h);
  assert.ok(validate({ kind: 'sequence', steps: [el('1'), el('2'), el('3')], window: 365, max_gap_days: 400 }).ok);
  assert.ok(!validate({ kind: 'sequence', steps: [el('1')], window: 365 }).ok);
  assert.ok(!validate({ ...assoc, extra: 1 }).ok);
  assert.ok(!validate({ ...assoc, a: el('1', { value_rule: { op: '>', value: 6.5 } }) }).ok);   // no unit
  assert.ok(validate({ ...assoc, a: el('1', { value_rule: { op: '>', value: 6.5, unit: '%' } }) }).ok);
  assert.ok(!validate({ kind: 'nope' }).ok); assert.ok(!validate(null).ok);
  console.log('pattern-def.js selftest: ok');
}
