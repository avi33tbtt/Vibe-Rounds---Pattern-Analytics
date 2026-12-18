// VibeRounds Pattern Analytics: strata beside the crude result of a tested cascade (row N12, plan §17, PD-33).
// Pure functions over events and patients (the inputs of runCascade). No adjusted model: each stratum gets the same crude 2x2 as cascade-strength.js, shown beside the overall one.
// Strata: age band, sex, number of encounters, observation length (first to last dated event). A patient with no usable value is in "unknown", never guessed into a band.
// A stratum "disagrees" when its direction (positive: CI above 1, negative: CI below 1, none: CI holds 1) differs from the crude direction. Strata whose cells are small
// (PD-10, masked) cannot be assessed and say so. The reverse order count is shown too. Confounding by indication is a limitation, not solved.
// Self-test: node cascade-strata.js --selftest
'use strict';
const { runCascade } = require('./cascade-test');
const { strength, hide, MIN_CELL } = require('./cascade-strength');
const { validateHypothesis } = require('./cascade-def');

const DAY = 86400000;
const AGE_BANDS = [[0, 18, 'under 18'], [18, 45, '18 to 44'], [45, 65, '45 to 64'], [65, Infinity, '65 and over']];
const ENC_BANDS = [[0, 1, 'none'], [1, 3, '1 to 2'], [3, 6, '3 to 5'], [6, Infinity, '6 or more']];
const OBS_BANDS = [[0, 365, 'under 1 year'], [365, 1095, '1 to under 3 years'], [1095, Infinity, '3 years or more']];
const LIMITS = Object.freeze(['Strata are crude and unadjusted; there is no adjusted model (PD-33).', 'Confounding by indication is not solved.',
  'Age is counted at the date of the latest event in the data unless a date is given.']);

const day = (t) => { const s = typeof t === 'string' ? t.slice(0, 10) : ''; const v = /^\d{4}-\d{2}(-\d{2})?$/.test(s) ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };
const band = (bands, x) => { if (x === null || x === undefined) return 'unknown'; const b = bands.find(([lo, hi]) => x >= lo && x < hi); return b ? b[2] : 'unknown'; };
// An empty 2x2 table has measures but no odds ratio (or_ci95 is null): it has no direction.
const direction = (m) => (!m || !Array.isArray(m.or_ci95) ? null : m.or_ci95[0] > 1 ? 'positive' : m.or_ci95[1] < 1 ? 'negative' : 'none');

function facts(events, patients, asOf) {
  const by = new Map();
  let latest = null;
  for (const e of events) {
    if (!e || e.patient === null || e.patient === undefined) continue;
    const f = by.get(e.patient) || { enc: 0, first: null, last: null };
    if (e.resource === 'Encounter') f.enc += 1;
    const d = day(e.t);
    if (d !== null) { f.first = f.first === null ? d : Math.min(f.first, d); f.last = f.last === null ? d : Math.max(f.last, d); latest = latest === null ? d : Math.max(latest, d); }
    by.set(e.patient, f);
  }
  const ref = asOf ? day(asOf) : latest, out = new Map();
  for (const p of patients) {
    if (out.has(p.id)) continue;
    const f = by.get(p.id) || { enc: 0, first: null, last: null }, b = day(p.birth);
    const age = b !== null && ref !== null && ref >= b ? (ref - b) / (365.25 * DAY) : null;
    out.set(p.id, {
      age_band: band(AGE_BANDS, age), sex: p.gender ? String(p.gender).toLowerCase() : 'unknown', encounters: band(ENC_BANDS, f.enc),
      observation: f.first === null ? 'unknown' : band(OBS_BANDS, (f.last - f.first) / DAY)
    });
  }
  return out;
}

function stratify(events, patients, hypothesis, opts = {}) {
  const v = validateHypothesis(hypothesis);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  const mask = opts.mask !== false, run = runCascade(events, patients, hypothesis, opts), fact = facts(events, patients, opts.asOf);
  const crude = strength(run, { mask: false }), crudeDir = direction(crude.measures && crude.measures.fisher_p !== null ? crude.measures : null);
  const dims = {};
  for (const key of ['age_band', 'sex', 'encounters', 'observation']) {
    const groups = new Map();
    for (const r of run.patients) { const g = fact.get(r.id) ? fact.get(r.id)[key] : 'unknown'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
    dims[key] = [...groups.keys()].sort().map((g) => {
      const rows = groups.get(g), raw = strength({ patients: rows }, { mask: false }), shown = strength({ patients: rows }, { mask });
      const t = raw.table, small = Object.values(t).some((x) => x < MIN_CELL), dir = direction(raw.measures);
      const assessable = !!crudeDir && !!dir && !(mask && small);
      return { stratum: g, patients: mask ? hide(rows.length) : rows.length, table: shown.table, measures: shown.measures,
        direction: mask && small ? null : dir, assessable, disagrees: assessable ? dir !== crudeDir : null };
    });
  }
  const rev = { ...hypothesis, steps: [...hypothesis.steps].reverse() }, rv = validateHypothesis(rev);
  const reverse = rv.ok ? runCascade(events, patients, rev, opts).by_class : null;
  const any = Object.values(dims).some((l) => l.some((s) => s.disagrees === true));
  return {
    crude: strength(run, { mask }), crude_direction: crudeDir, strata: dims, disagreement: any,
    disagreement_note: any ? 'At least one stratum points the other way from the crude result: the crude association may come from age, sex, visits or follow-up length.' : null,
    reverse_order: reverse ? { steps: rev.steps.map((s) => s.code), complete: mask ? hide(reverse.complete) : reverse.complete } : null,
    limitations: [...LIMITS]
  };
}

module.exports = { AGE_BANDS, ENC_BANDS, OBS_BANDS, LIMITS, facts, direction, stratify };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(band(AGE_BANDS, 64.99), '45 to 64'); assert.strictEqual(band(AGE_BANDS, 65), '65 and over'); assert.strictEqual(band(AGE_BANDS, null), 'unknown');
  assert.strictEqual(band(ENC_BANDS, 0), 'none'); assert.strictEqual(band(OBS_BANDS, 364), 'under 1 year'); assert.strictEqual(band(OBS_BANDS, 365), '1 to under 3 years');
  assert.strictEqual(day('2020-03'), Date.parse('2020-03')); assert.strictEqual(day('bad'), null); assert.strictEqual(day(null), null);
  assert.strictEqual(direction({ or_ci95: [1.2, 3] }), 'positive'); assert.strictEqual(direction({ or_ci95: [0.2, 0.8] }), 'negative'); assert.strictEqual(direction({ or_ci95: [0.5, 2] }), 'none'); assert.strictEqual(direction(null), null);
  const f = facts([{ patient: 'p', resource: 'Encounter', t: '2020-01-01' }, { patient: 'p', resource: 'Encounter', t: '2022-01-01' }], [{ id: 'p', birth: '1950-01-01', gender: 'Female' }, { id: 'q' }]);
  assert.deepStrictEqual(f.get('p'), { age_band: '65 and over', sex: 'female', encounters: '1 to 2', observation: '1 to under 3 years' });
  assert.deepStrictEqual(f.get('q'), { age_band: 'unknown', sex: 'unknown', encounters: 'none', observation: 'unknown' });
  assert.throws(() => stratify([], [], { steps: [] }), /invalid hypothesis/);
  console.log('cascade-strata.js selftest: ok');
}
