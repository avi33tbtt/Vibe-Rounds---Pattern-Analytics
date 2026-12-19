// VibeRounds Pattern Analytics: example hypotheses for Test Your Cascade, built from the batch itself (so they work on the user's data).
// GET /api/elements/cascade-examples?batch= (elements-routes.js). Read-only pool, ONE shared CTE, codes as values, the batch id checked by validSuffix.
// What is read: the first day each patient has each of the 25 most common coded elements (day precision or finer, entered-in-error left out).
// Order is by that first day, so it shows order, not cause. Only counts of at least MIN_N patients leave the database (PD-10); no patient id, date or value does.
// Examples: the most common ordered pair; the most common quick follow-up (within 30 days); that pair extended by a third step; that pair inside the most common cohort.
// Every example is checked with validateHypothesis, and one that is not valid is left out. Self-test: node cascade-suggest.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { validateHypothesis } = require('./cascade-def');

const MIN_N = 5, TOP = 25, WINDOWS = [[7, 'd7'], [30, 'd30'], [90, 'd90'], [180, 'd180'], [365, 'd365']];

const base = (batch) => `WITH ev AS (
  SELECT patient, system, code, min(substr(t, 1, 10)::date) AS d, min(display) AS disp
  FROM cce_${batch}
  WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown' AND NULLIF(btrim(system), '') IS NOT NULL AND NULLIF(btrim(code), '') IS NOT NULL
    AND t IS NOT NULL AND t_precision IN ('day', 'instant') AND status IS DISTINCT FROM 'entered-in-error'
  GROUP BY patient, system, code),
top AS (SELECT system, code FROM ev GROUP BY system, code ORDER BY count(*) DESC, system COLLATE "C", code COLLATE "C" LIMIT ${TOP}),
f AS (SELECT ev.* FROM ev JOIN top USING (system, code))`;

// Ordered pairs: patients with a and, on a later day, b; the 75th percentile of the days between and how many are within 30 days.
function pairsSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `${base(batch)}
SELECT a.system AS a_system, a.code AS a_code, min(a.disp) AS a_display, b.system AS b_system, b.code AS b_code, min(b.disp) AS b_display,
  count(*)::int AS n, percentile_disc(0.75) WITHIN GROUP (ORDER BY (b.d - a.d))::int AS p75, count(*) FILTER (WHERE b.d - a.d <= 30)::int AS n30
FROM f a JOIN f b ON a.patient = b.patient AND b.d > a.d AND (a.system, a.code) <> (b.system, b.code)
GROUP BY a.system, a.code, b.system, b.code HAVING count(*) >= ${MIN_N}
ORDER BY n DESC, a.system COLLATE "C", a.code COLLATE "C", b.system COLLATE "C", b.code COLLATE "C" LIMIT 40`;
}
// A third step after the pair (a, b): $1 $2 = a, $3 $4 = b.
function thirdSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `${base(batch)}
SELECT c.system, c.code, min(c.disp) AS display, count(*)::int AS n
FROM f a JOIN f b ON a.patient = b.patient AND b.d > a.d AND a.system = $1 AND a.code = $2 AND b.system = $3 AND b.code = $4
JOIN f c ON c.patient = a.patient AND c.d > b.d AND (c.system, c.code) NOT IN (($1, $2), ($3, $4))
GROUP BY c.system, c.code HAVING count(*) >= ${MIN_N} ORDER BY n DESC, c.system COLLATE "C", c.code COLLATE "C" LIMIT 1`;
}
// A cohort requirement for the pair (a, b): the common element that most of those patients also have (any day).
function cohortSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `${base(batch)}
SELECT c.system, c.code, min(c.disp) AS display, count(*)::int AS n
FROM f a JOIN f b ON a.patient = b.patient AND b.d > a.d AND a.system = $1 AND a.code = $2 AND b.system = $3 AND b.code = $4
JOIN f c ON c.patient = a.patient AND (c.system, c.code) NOT IN (($1, $2), ($3, $4))
GROUP BY c.system, c.code HAVING count(*) >= ${MIN_N} ORDER BY n DESC, c.system COLLATE "C", c.code COLLATE "C" LIMIT 1`;
}

const el = (system, code) => ({ system, code });
const name = (display, code) => (typeof display === 'string' && display.trim() ? display.trim().slice(0, 80) : code);
// The smallest named window that holds the 75th percentile of the gaps (so most of the patients are inside it), else a year.
const windowFor = (p75) => (WINDOWS.find(([days]) => days >= p75) || WINDOWS[WINDOWS.length - 1])[1];

// suggest(db, batch) -> { basis, examples: [{ id, title, why, hypothesis }] } (empty when the batch has no pair of at least MIN_N patients).
// Try again (owner ask): with opts.random the pair is chosen at random among the pairs seen in at least MIN_N patients (not the one in opts.skip, when another exists),
// so each press gives new choices; opts.rand is the random source (tests pass their own). The reply names the chosen pair in `pair` so the page can send it back as skip.
const pairKey = (p) => `${p.a_system}|${p.a_code}>${p.b_system}|${p.b_code}`;
async function suggest(db, batch, opts) {
  if (!db || typeof db.query !== 'function') throw new Error('suggest needs the read-only database pool');
  const pairs = (await db.query(pairsSql(batch))).rows;
  if (!pairs.length) return { basis: `Pairs seen in at least ${MIN_N} patients`, examples: [] };
  const out = [], push = (id, title, why, hypothesis) => { if (validateHypothesis(hypothesis).ok) out.push({ id, title, why, hypothesis }); };
  const label = (x, side) => name(x[`${side}_display`], x[`${side}_code`]);
  const random = !!(opts && opts.random), rand = (opts && typeof opts.rand === 'function') ? opts.rand : Math.random, skip = opts && typeof opts.skip === 'string' ? opts.skip : '';
  const choose = (list) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const fresh = (list) => { const o = list.filter((p) => pairKey(p) !== skip); return o.length ? o : list; };
  const a = random ? choose(fresh(pairs)) : pairs[0], A = el(a.a_system, a.a_code), B = el(a.b_system, a.b_code);
  push('common-pair', 'The most common two-step sequence',
    `${a.n} patients have ${label(a, 'a')}, then ${label(a, 'b')} on a later day. The window holds most of them.`,
    { steps: [A, B], window: windowFor(a.p75) });
  const quick = pairs.filter((p) => p.n30 >= MIN_N).sort((x, y) => y.n30 - x.n30), others = quick.filter((p) => pairKey(p) !== pairKey(a)), q = !quick.length ? undefined : random ? choose(others.length ? others : quick) : quick[0];
  if (q) push('quick-follow-up', 'A quick follow-up (within 30 days)',
    `${q.n30} patients have ${label(q, 'a')}, then ${label(q, 'b')} within 30 days.`,
    { steps: [el(q.a_system, q.a_code), el(q.b_system, q.b_code)], window: 'd30' });
  const third = (await db.query(thirdSql(batch), [a.a_system, a.a_code, a.b_system, a.b_code])).rows[0];
  if (third) push('three-steps', 'Three steps in order',
    `${third.n} patients have ${label(a, 'a')}, ${label(a, 'b')}, then ${name(third.display, third.code)}, each on a later day.`,
    { steps: [A, B, el(third.system, third.code)], window: 'd365' });
  const cohort = (await db.query(cohortSql(batch), [a.a_system, a.a_code, a.b_system, a.b_code])).rows[0];
  if (cohort) push('with-cohort', 'The same sequence among patients with another element',
    `Among patients who also have ${name(cohort.display, cohort.code)} (${cohort.n} of the patients with the sequence), ${label(a, 'a')} then ${label(a, 'b')}.`,
    { scope: { require: [el(cohort.system, cohort.code)] }, steps: [A, B], window: windowFor(a.p75) });
  return { pair: pairKey(a), basis: `First day each patient has each of the ${TOP} most common coded elements; pairs seen in at least ${MIN_N} patients`, examples: out };
}

module.exports = { MIN_N, TOP, pairKey, pairsSql, thirdSql, cohortSql, windowFor, suggest };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  for (const f of [pairsSql, thirdSql, cohortSql]) { assert.throws(() => f('bad;name'), /batch/); assert.ok(!/INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT/i.test(f('demo'))); }
  assert.deepStrictEqual([windowFor(3), windowFor(30), windowFor(31), windowFor(400)], ['d7', 'd30', 'd90', 'd365']);
  const row = (o) => ({ a_system: 'S', a_code: 'a', a_display: 'Alpha', b_system: 'S', b_code: 'b', b_display: 'Beta', n: 12, p75: 20, n30: 9, ...o });
  const fake = (pairs, third, cohort) => ({ query: async (sql) => ({ rows: /^WITH ev[\s\S]*GROUP BY a\.system/.test(sql) ? pairs : /c\.d > b\.d/.test(sql) ? (third ? [third] : []) : (cohort ? [cohort] : []) }) });
  suggest(fake([row({}), row({ b_code: 'c', n: 8, n30: 8 })], { system: 'S', code: 'c', display: 'Gamma', n: 6 }, { system: 'S', code: 'z', display: null, n: 7 }), 'demo').then((r) => {
    assert.deepStrictEqual(r.examples.map((e) => e.id), ['common-pair', 'quick-follow-up', 'three-steps', 'with-cohort']);
    assert.strictEqual(r.examples[0].hypothesis.window, 'd30');
    assert.strictEqual(r.examples[1].hypothesis.steps[1].code, 'b');   // 9 within 30 days beats 8
    assert.deepStrictEqual(r.examples[3].hypothesis.scope.require, [{ system: 'S', code: 'z' }]);
    assert.strictEqual(r.pair, 'S|a>S|b');
    const many = [row({}), row({ b_code: 'c', n: 8, n30: 8 }), row({ b_code: 'd', n: 7, n30: 6 })];
    return suggest(fake(many, null, null), 'demo', { random: true, rand: () => 0.99, skip: 'S|a>S|d' }).then((x) => {
      assert.strictEqual(x.pair, 'S|a>S|c');                           // the last pair is the skipped one, so the last of the others is taken
      return suggest(fake(many, null, null), 'demo', { random: true, rand: () => 0, skip: 'S|a>S|b' });
    }).then((x) => { assert.strictEqual(x.pair, 'S|a>S|c'); return suggest(fake([], null, null), 'demo'); });
  }).then((r) => { assert.deepStrictEqual(r.examples, []); console.log('cascade-suggest.js selftest: ok'); }).catch((e) => { console.error(e); process.exit(1); });
}
