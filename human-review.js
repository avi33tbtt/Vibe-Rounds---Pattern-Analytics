// VibeRounds Pattern Analytics: human review decisions (row F1, plan §6 and §5.3, PD-7, PD-18). Table: pa_review_human, registered as one schema step (after the pattern registry).
// - pa_review_human is append-only (UPDATE, DELETE and TRUNCATE are refused, PD-7). A later decision never edits an earlier one: the newest decision for the current version counts (registry.js lifecycle()).
// - A decision is pinned to a pattern version AND an evidence run id. Both must exist together (database foreign key on id, pattern, version) and the reviewer must have seen the run:
//   appendDecision accepts only the CURRENT version and only its LATEST evidence run. A newer run means a new decision.
// - "verified" needs the limitations tick (also a database CHECK). A decision without a reviewer is refused.
// - Second-reviewer rule (PD-18): with REQUIRE_SECOND_REVIEWER=true a reviewer cannot verify a pattern they created, or a version they wrote. Default false in the prototype.
// - humanReviews(pool) is the `reviews` loader that registry.js list and get take (row D3); it returns the human decisions only (AI, revalidation and anomaly rows come with their own rows).
// Nothing here reads patient data. Parameterised SQL only. Self-test: node human-review.js --selftest
'use strict';

const DECISIONS = Object.freeze(['verified', 'rejected', 'needs_investigation']);
const MAX_NOTE = 4000;

const STATEMENTS = Object.freeze([
  // lets pa_review_human point at (run, pattern, version) together, so a decision cannot name a run of another pattern or version
  'CREATE UNIQUE INDEX IF NOT EXISTS pa_evidence_pin_idx ON pa_evidence (id, pattern_id, version)',
  `CREATE TABLE IF NOT EXISTS pa_review_human (
     id bigserial PRIMARY KEY,
     pattern_id text NOT NULL,
     version integer NOT NULL,
     evidence_id bigint NOT NULL,
     decision text NOT NULL CHECK (decision IN ('verified', 'rejected', 'needs_investigation')),
     note text CHECK (note IS NULL OR length(note) <= ${MAX_NOTE}),
     limitations_ack boolean NOT NULL DEFAULT false,
     reviewer text NOT NULL CHECK (reviewer <> ''),
     created_at timestamptz NOT NULL DEFAULT now(),
     CHECK (decision <> 'verified' OR limitations_ack),
     FOREIGN KEY (evidence_id, pattern_id, version) REFERENCES pa_evidence (id, pattern_id, version))`,
  'CREATE INDEX IF NOT EXISTS pa_review_human_pattern_idx ON pa_review_human (pattern_id, version, id)',
  'DROP TRIGGER IF EXISTS pa_review_human_row ON pa_review_human',
  'CREATE TRIGGER pa_review_human_row BEFORE UPDATE OR DELETE ON pa_review_human FOR EACH ROW EXECUTE FUNCTION pa_append_only()',
  'DROP TRIGGER IF EXISTS pa_review_human_truncate ON pa_review_human',
  'CREATE TRIGGER pa_review_human_truncate BEFORE TRUNCATE ON pa_review_human FOR EACH STATEMENT EXECUTE FUNCTION pa_append_only()'
]);

function register(schema) { schema.register('human-review', [...STATEMENTS]); return schema; }   // after registry-schema: it makes pa_append_only()

const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e; };       // code: invalid | not_found | stale | second_reviewer
const text = (x) => typeof x === 'string' && x.trim() !== '';

// Checks an input before any SQL. input = { pattern_id, version, evidence_id, decision, note?, limitations_ack? }. Returns the clean pieces.
function checkDecision(input, reviewer) {
  const bad = (msg) => fail('invalid', msg);
  if (!text(reviewer)) bad('a reviewer is needed');
  if (input === null || typeof input !== 'object' || Array.isArray(input)) bad('decision must be an object');
  if (typeof input.pattern_id !== 'string' || !/^PAT-\d{6,}$/.test(input.pattern_id)) bad('pattern_id must look like PAT-000001');
  if (!Number.isSafeInteger(input.version) || input.version < 1) bad('version must be a whole number, 1 or more');
  const ev = typeof input.evidence_id === 'number' && Number.isSafeInteger(input.evidence_id) && input.evidence_id >= 1 ? String(input.evidence_id) : input.evidence_id;
  if (typeof ev !== 'string' || !/^[1-9]\d{0,17}$/.test(ev)) bad('evidence_id is needed (the evidence run that was reviewed)');
  if (!DECISIONS.includes(input.decision)) bad(`decision must be one of ${DECISIONS.join(', ')}`);
  if (input.note !== undefined && input.note !== null && (typeof input.note !== 'string' || input.note.length > MAX_NOTE)) bad(`note must be text of at most ${MAX_NOTE} characters`);
  if (input.limitations_ack !== undefined && typeof input.limitations_ack !== 'boolean') bad('limitations_ack must be true or false');
  const ack = input.limitations_ack === true;
  if (input.decision === 'verified' && !ack) bad('verifying needs the limitations to be acknowledged');
  const note = typeof input.note === 'string' && input.note.trim() !== '' ? input.note.trim() : null;
  return { pattern_id: input.pattern_id, version: input.version, evidence_id: ev, decision: input.decision, note, limitations_ack: ack, reviewer: reviewer.trim() };
}

const secondReviewerOn = (env = process.env) => String(env.REQUIRE_SECOND_REVIEWER || '').trim().toLowerCase() === 'true';
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// Appends one decision. Returns { id, pattern_id, version, evidence_id, decision, reviewer, created_at }. Nothing is written when any check fails.
// opts.requireSecond overrides REQUIRE_SECOND_REVIEWER (tests).
async function appendDecision(pool, input, reviewer, opts = {}) {
  const d = checkDecision(input, reviewer);
  const requireSecond = opts.requireSecond === undefined ? secondReviewerOn() : !!opts.requireSecond;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = (await client.query('SELECT created_by, current_version FROM pa_pattern WHERE id = $1 FOR SHARE', [d.pattern_id])).rows[0];   // the share lock keeps a new version from appearing mid-decision
    if (!p) fail('not_found', `pattern ${d.pattern_id} does not exist`);
    if (p.current_version !== d.version) fail('stale', `version ${d.version} is not the current version (${p.current_version}); only the current version can be reviewed`);
    const latest = (await client.query('SELECT id::text AS id FROM pa_evidence WHERE pattern_id = $1 AND version = $2 ORDER BY id DESC LIMIT 1', [d.pattern_id, d.version])).rows[0];
    if (!latest) fail('stale', 'this version has no evidence run to review');
    if (latest.id !== d.evidence_id) fail('stale', `evidence run ${d.evidence_id} is not the latest run of this version (latest: ${latest.id}); review the latest run`);
    if (requireSecond && d.decision === 'verified') {
      const v = (await client.query('SELECT created_by FROM pa_pattern_version WHERE pattern_id = $1 AND version = $2', [d.pattern_id, d.version])).rows[0];
      if (same(d.reviewer, p.created_by) || (v && same(d.reviewer, v.created_by))) fail('second_reviewer', 'a second reviewer is required: you created this pattern or this version');
    }
    const r = await client.query(
      'INSERT INTO pa_review_human (pattern_id, version, evidence_id, decision, note, limitations_ack, reviewer) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text AS id, created_at',
      [d.pattern_id, d.version, d.evidence_id, d.decision, d.note, d.limitations_ack, d.reviewer]);
    await client.query('COMMIT');
    return { id: r.rows[0].id, pattern_id: d.pattern_id, version: d.version, evidence_id: d.evidence_id, decision: d.decision, reviewer: d.reviewer, created_at: r.rows[0].created_at };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// The `reviews` loader for registry.js listPatterns / getPattern: async (patternIds) => { [id]: { human: [...] } }, oldest first. Notes are included (the timeline shows them).
async function humanReviews(pool, ids) {
  const out = {};
  if (!Array.isArray(ids) || !ids.length) return out;
  const r = await pool.query(
    `SELECT id::text AS id, pattern_id, version, evidence_id::text AS evidence_id, decision, note, limitations_ack, reviewer, created_at
       FROM pa_review_human WHERE pattern_id = ANY($1::text[]) ORDER BY id`, [ids]);
  for (const row of r.rows) (out[row.pattern_id] = out[row.pattern_id] || { human: [] }).human.push(row);
  return out;
}

module.exports = { DECISIONS, MAX_NOTE, STATEMENTS, register, checkDecision, appendDecision, humanReviews, secondReviewerOn };

if (require.main === module && process.argv.includes('--selftest')) {
  (async () => {
    const assert = require('assert');
    const { createSchema } = require('./schema');
    const { register: registerRegistry } = require('./registry-schema');
    const s = register(registerRegistry(createSchema()));                 // passes the schema safety check
    assert.throws(() => register(s), /twice/);
    const sql = STATEMENTS.join('\n');
    assert.ok(/CREATE TABLE IF NOT EXISTS pa_review_human \(/.test(sql) && sql.includes('pa_review_human_row BEFORE UPDATE OR DELETE') && sql.includes('pa_review_human_truncate BEFORE TRUNCATE'));
    assert.ok(sql.includes("CHECK (decision <> 'verified' OR limitations_ack)") && sql.includes('FOREIGN KEY (evidence_id, pattern_id, version)'));
    const good = { pattern_id: 'PAT-000001', version: 2, evidence_id: '9', decision: 'verified', limitations_ack: true, note: ' ok ' };
    assert.deepStrictEqual(checkDecision(good, ' sita '), { pattern_id: 'PAT-000001', version: 2, evidence_id: '9', decision: 'verified', note: 'ok', limitations_ack: true, reviewer: 'sita' });
    assert.strictEqual(checkDecision({ ...good, evidence_id: 9 }, 'sita').evidence_id, '9');
    for (const [bad, re] of [[{ ...good, pattern_id: 'x' }, /pattern_id/], [{ ...good, version: 0 }, /version/], [{ ...good, version: '2' }, /version/], [{ ...good, evidence_id: undefined }, /evidence_id/],
      [{ ...good, evidence_id: '0' }, /evidence_id/], [{ ...good, evidence_id: 'a1' }, /evidence_id/], [{ ...good, decision: 'approved' }, /decision must be/], [{ ...good, limitations_ack: false }, /limitations/],
      [{ ...good, limitations_ack: undefined }, /limitations/], [{ ...good, limitations_ack: 'yes' }, /limitations_ack/], [{ ...good, note: 5 }, /note/], [{ ...good, note: 'x'.repeat(MAX_NOTE + 1) }, /note/], [null, /object/]]) {
      assert.throws(() => checkDecision(bad, 'sita'), (e) => e.code === 'invalid' && re.test(e.message), JSON.stringify(bad));
    }
    assert.throws(() => checkDecision(good, ' '), /reviewer/);
    assert.strictEqual(checkDecision({ ...good, decision: 'rejected', limitations_ack: undefined, note: '  ' }, 'sita').note, null);   // a rejection needs no tick
    assert.strictEqual(secondReviewerOn({ REQUIRE_SECOND_REVIEWER: 'TRUE' }), true); assert.strictEqual(secondReviewerOn({}), false); assert.strictEqual(secondReviewerOn({ REQUIRE_SECOND_REVIEWER: 'false' }), false);
    // transaction shape with a fake pool
    const run = (o) => {
      const sent = []; let released = 0;
      const client = { query: async (q) => {
        sent.push(q.split(' ').slice(0, 3).join(' '));
        if (q.startsWith('SELECT created_by, current_version')) return { rows: o.pattern === null ? [] : [o.pattern || { created_by: 'avi', current_version: 2 }] };
        if (q.startsWith('SELECT id::text')) return { rows: o.latest === null ? [] : [{ id: o.latest || '9' }] };
        if (q.startsWith('SELECT created_by FROM')) return { rows: [{ created_by: o.versionBy || 'avi' }] };
        if (q.startsWith('INSERT')) return { rows: [{ id: '5', created_at: new Date(0) }] };
        return { rows: [] };
      }, release: () => { released += 1; } };
      return { sent, get released() { return released; }, pool: { connect: async () => client } };
    };
    let t = run({}); const ok = await appendDecision(t.pool, good, 'sita', { requireSecond: false });
    assert.deepStrictEqual([ok.id, ok.pattern_id, ok.version, ok.evidence_id, ok.decision, ok.reviewer], ['5', 'PAT-000001', 2, '9', 'verified', 'sita']);
    assert.deepStrictEqual(t.sent, ['BEGIN', 'SELECT created_by, current_version', 'SELECT id::text AS', 'INSERT INTO pa_review_human', 'COMMIT']); assert.strictEqual(t.released, 1);
    const refused = async (o, input, who, opts, code) => { const r = run(o); await assert.rejects(appendDecision(r.pool, input, who, opts), (e) => e.code === code); assert.ok(r.sent.includes('ROLLBACK') && !r.sent.includes('COMMIT') && !r.sent.some((x) => x.startsWith('INSERT')) && r.released === 1); };
    await refused({ pattern: null }, good, 'sita', { requireSecond: false }, 'not_found');
    await refused({ pattern: { created_by: 'avi', current_version: 3 } }, good, 'sita', { requireSecond: false }, 'stale');            // not the current version
    await refused({ latest: '12' }, good, 'sita', { requireSecond: false }, 'stale');                                                // not the latest run
    await refused({ latest: null }, good, 'sita', { requireSecond: false }, 'stale');                                                // no run at all
    await refused({}, good, 'AVI', { requireSecond: true }, 'second_reviewer');                                                      // pattern creator, any letter case
    await refused({ pattern: { created_by: 'x', current_version: 2 }, versionBy: 'sita' }, good, 'sita', { requireSecond: true }, 'second_reviewer');   // version author
    t = run({}); await appendDecision(t.pool, good, 'sita', { requireSecond: true }); assert.ok(t.sent.includes('COMMIT'));          // a different person may verify
    t = run({}); await appendDecision(t.pool, { ...good, decision: 'rejected' }, 'avi', { requireSecond: true }); assert.ok(t.sent.includes('COMMIT'));   // the rule is about approving, not rejecting
    t = run({}); await assert.rejects(appendDecision(t.pool, { ...good, decision: 'nope' }, 'sita'), /decision/); assert.deepStrictEqual(t.sent, []);   // a bad input never reaches SQL
    console.log('human-review.js selftest: ok');
  })().catch((e) => { console.error(e); process.exit(1); });
}
