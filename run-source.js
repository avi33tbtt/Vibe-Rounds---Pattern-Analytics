// VibeRounds Pattern Analytics: the data source of a discovery run, part 1 (row C12a, plan 5.2 and 10). Binds the database to the runner of run.js, which itself never touches it.
// makeRunSource(db, batch) gives the `source` object that runAssociation, runSequence, runTemporal, runRates and runAnomaly ask for. db is the READ-ONLY pool (getReadonly); the batch id is checked by validSuffix.
// - dictionary(): the element dictionary of the batch (elements-routes.js dictionarySql, the same rows /api/elements gives), cut to LIMIT rows (the query reads one more to know it is cut), most patients first.
// - pairCounts(pair): the 2x2 patient counts of one pair (miner-assoc.js pairCountsQuery, checked by countsOf).
// - seqCounts(pair, { window_days }): the order counts of one ordered pair (miner-seq.js seqCountsQuery).
// - temporal(anchor, lab, params): the aggregate row of temporalQuery; rates(anchor, event, params): the aggregate row of rateQuery. The runner checks them again (temporalSummaryOf, rateSummaryOf).
// Counts only: every query returns whole numbers, medians or quartiles, never a patient id, a date or a record. Every statement is parameterised and SELECT only; a statement that is not is refused before it is sent. Each call is ONE statement.
// Part 2 (row C12b) adds outlierItems. Heavy work (TRACKER rule 10): one statement per pair, so a run's job calls these one after another with a yield between kinds, never inside a request.
// Self-test: node run-source.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { dictionarySql, LIMIT } = require('./elements-routes');
const A = require('./miner-assoc');
const S = require('./miner-seq');
const T = require('./miner-temporal');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const READ_ONLY = /^\s*(SELECT|WITH)\b/i, WRITES = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/i;

function makeRunSource(db, batch) {
  if (!db || typeof db.query !== 'function') bad('makeRunSource needs the read-only database pool');
  if (!validSuffix(batch)) bad('Invalid batch id');
  const one = async (q) => {
    if (!READ_ONLY.test(q.text) || WRITES.test(q.text) || !Array.isArray(q.values)) bad('only a parameterised SELECT may be sent');
    const r = await db.query(q.text, q.values);
    return r.rows[0];
  };
  return {
    batch,
    async dictionary() {
      const sql = dictionarySql(batch);
      if (!READ_ONLY.test(sql) || WRITES.test(sql)) bad('only a SELECT may be sent');
      const r = await db.query(sql, []);
      return r.rows.slice(0, LIMIT);
    },
    pairCounts: async (pair) => A.countsOf(await one(A.pairCountsQuery(batch, pair))),
    seqCounts: async (pair, params) => S.seqCountsOf(await one(S.seqCountsQuery(batch, pair, params))),
    temporal: async (anchor, lab, params) => one(T.temporalQuery(batch, anchor, lab, params)),
    rates: async (anchor, event, params) => one(T.rateQuery(batch, anchor, event, params))
  };
}

module.exports = { makeRunSource };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  (async () => {
    const sent = [];
    const db = { query: async (text, values) => { sent.push({ text, values }); return { rows: text.includes('GROUP BY resource') ? Array.from({ length: LIMIT + 1 }, (_, i) => ({ code: `c${i}` })) : [{ n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 }] }; } };
    const src = makeRunSource(db, 'demo');
    assert.strictEqual((await src.dictionary()).length, LIMIT);
    const el = (code) => ({ system: 'S', code });
    assert.deepStrictEqual(await src.pairCounts({ a: el('a'), b: el('b') }), { n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 });
    assert.ok(sent.every((c) => /^\s*(SELECT|WITH)/i.test(c.text) && Array.isArray(c.values)));
    assert.throws(() => makeRunSource(db, 'x;drop'), /Invalid batch id/);
    assert.throws(() => makeRunSource({}, 'demo'), /pool/);
    console.log('run-source.js self-test ok');
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
