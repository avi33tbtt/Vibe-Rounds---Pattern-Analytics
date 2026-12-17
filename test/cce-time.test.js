// Row B4 tests: time rules. Run: node --test test/cce-time.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const T = require('../cce-time');
const { FHIR_TABLES } = require('../fhir-tables');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cce-time.js'), '--selftest']).toString(), /selftest: ok/);
});

test('every stored clinical resource type has a primary-time rule; Patient has none', () => {
  for (const t of FHIR_TABLES.filter((x) => x.res !== 'Patient')) assert.ok(T.PRIMARY[t.res], t.res);
  assert.ok(!T.PRIMARY.Patient && !T.PRIMARY.Organization);
});

test('the shipped fixtures: each element has a kind, and a null time always has a reason', () => {
  const dir = path.join(__dirname, 'fixtures', 'bundles');
  let withTime = 0, n = 0;
  for (const f of fs.readdirSync(dir)) {
    const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const r of (b.entry || []).map((e) => e.resource).filter((r) => T.PRIMARY[r.resourceType])) {
      const x = T.timeOf(r); n++;
      assert.ok(T.KINDS.includes(x.t_kind), `${f} ${r.resourceType}`);
      if (x.t) { withTime++; assert.ok(T.PRECISIONS.includes(x.t_precision)); assert.strictEqual(x.reason, null); } else assert.ok(x.reason);
    }
  }
  assert.ok(n > 0 && withTime > 0, `${withTime}/${n}`);
});

test('a primary time is never replaced by another kind', () => {
  for (const [type, def] of Object.entries(T.PRIMARY)) {
    const other = Object.entries(def.kinds).find(([k]) => k !== def.primary);
    if (!other) continue;
    const r = { resourceType: type };
    other[1][0].split('.').reduce((o, k, i, a) => (o[k] = i === a.length - 1 ? '2020-01-01' : {}), r);
    assert.strictEqual(T.timeOf(r).t, null, `${type} must not fall back to ${other[0]}`);
    assert.strictEqual(T.timeOf(r, other[0]).t, '2020-01-01', `${type} ${other[0]} on request`);
  }
});

test('the same-day rule and the ordering of coarse values', () => {
  const E = (t, p) => ({ t, t_precision: p });
  assert.strictEqual(T.compare(E('2020-03-05', 'day'), E('2020-03-05', 'day')), 'simultaneous');
  assert.strictEqual(T.compare(E('2020-03-05', 'day'), E('2020-03-06', 'day')), 'before');
  assert.strictEqual(T.compare(E('2020-03-01', 'month'), E('2020-03-20', 'day')), 'indeterminate');
});

test('years 0001 to 0099 stay as written (row B12)', () => {
  for (const [text, iso] of [['0050', '0050-01-01'], ['0099-12', '0099-12-01'], ['0004-02-29', '0004-02-29']]) {
    const x = T.parseTime(text);
    assert.strictEqual(x.t, iso);
    assert.strictEqual(x.startMs, Date.parse(`${iso}T00:00:00Z`), text);
  }
  assert.strictEqual(T.parseTime('0099-12-31T23:30:00-01:00').t, '0100-01-01T00:30:00.000Z');
  assert.strictEqual(T.diffDays({ t: '0099-12-31', t_precision: 'day' }, { t: '0100-01-01', t_precision: 'day' }), 1);
});
