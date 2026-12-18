// VibeRounds Pattern Analytics: stored AI reviews (row E2a, plan §6 and §5.5, PD-7, PD-13). Table: pa_review_ai, registered as one schema step (after the human review step).
// - pa_review_ai is append-only (UPDATE, DELETE and TRUNCATE are refused, PD-7). A later review never edits an earlier one.
// - A review is pinned to a pattern version AND an evidence run id (database foreign key on id, pattern, version). appendAiReview accepts only the CURRENT version and only its LATEST evidence run.
// - status "ok" stores the checked output, its plausibility and the server flags. status "error" stores the reason and no output: a bad reply is an error row, never a silent pass (§5.5).
// - The review is advisory: nothing here changes a lifecycle label. Nothing here calls a model or reads patient data. Parameterised SQL only.
// - preview_hash is the sha256 (64 hex characters) of the previewed request, from the gate (row E2b).
// - aiReviews(pool, ids) is the AI half of the registry `reviews` loader: async (patternIds) => { [id]: { ai: [...] } }, oldest first. Joining it with humanReviews is a later row.
// Self-test: node ai-review.js --selftest
'use strict';

const { PLAUSIBILITY } = require('./ai-review-schema');

const STATUSES = Object.freeze(['ok', 'error']);
const MAX_ERROR = 2000;
const MAX_NAME = 200;

const STATEMENTS = Object.freeze([
  // the human review step already makes this index; repeated here so this step stands alone
  'CREATE UNIQUE INDEX IF NOT EXISTS pa_evidence_pin_idx ON pa_evidence (id, pattern_id, version)',
  `CREATE TABLE IF NOT EXISTS pa_review_ai (
     id bigserial PRIMARY KEY,
     pattern_id text NOT NULL,
     version integer NOT NULL,
     evidence_id bigint NOT NULL,
     status text NOT NULL CHECK (status IN ('ok', 'error')),
     output jsonb,
     flags jsonb NOT NULL DEFAULT '[]'::jsonb,
     error text CHECK (error IS NULL OR length(error) <= ${MAX_ERROR}),
     plausibility text CHECK (plausibility IS NULL OR plausibility IN ('plausible', 'questionable', 'implausible', 'cannot_judge')),
     model text NOT NULL CHECK (model <> ''),
     prompt_version text NOT NULL CHECK (prompt_version <> ''),
     preview_hash text NOT NULL CHECK (preview_hash ~ '^[0-9a-f]{64}$'),
     created_at timestamptz NOT NULL DEFAULT now(),
     created_by text NOT NULL CHECK (created_by <> ''),
     CHECK ((status = 'ok' AND output IS NOT NULL AND plausibility IS NOT NULL AND error IS NULL) OR (status = 'error' AND output IS NULL AND plausibility IS NULL AND error IS NOT NULL)),
     FOREIGN KEY (evidence_id, pattern_id, version) REFERENCES pa_evidence (id, pattern_id, version))`,
  'CREATE INDEX IF NOT EXISTS pa_review_ai_pattern_idx ON pa_review_ai (pattern_id, version, id)',
  'DROP TRIGGER IF EXISTS pa_review_ai_row ON pa_review_ai',
  'CREATE TRIGGER pa_review_ai_row BEFORE UPDATE OR DELETE ON pa_review_ai FOR EACH ROW EXECUTE FUNCTION pa_append_only()',
  'DROP TRIGGER IF EXISTS pa_review_ai_truncate ON pa_review_ai',
  'CREATE TRIGGER pa_review_ai_truncate BEFORE TRUNCATE ON pa_review_ai FOR EACH STATEMENT EXECUTE FUNCTION pa_append_only()'
]);

function register(schema) { schema.register('ai-review', [...STATEMENTS]); return schema; }   // after registry-schema: it makes pa_append_only()

const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e; };       // code: invalid | not_found | stale
const text = (x) => typeof x === 'string' && x.trim() !== '';
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Checks an input before any SQL. input = { pattern_id, version, evidence_id, status, output?, flags?, error?, model, prompt_version, preview_hash }. Returns the clean pieces.
function checkReview(input, createdBy) {
  const bad = (msg) => fail('invalid', msg);
  if (!text(createdBy)) bad('a signed-in user is needed');
  if (!isObj(input)) bad('review must be an object');
  if (typeof input.pattern_id !== 'string' || !/^PAT-\d{6,}$/.test(input.pattern_id)) bad('pattern_id must look like PAT-000001');
  if (!Number.isSafeInteger(input.version) || input.version < 1) bad('version must be a whole number, 1 or more');
  const ev = typeof input.evidence_id === 'number' && Number.isSafeInteger(input.evidence_id) && input.evidence_id >= 1 ? String(input.evidence_id) : input.evidence_id;
  if (typeof ev !== 'string' || !/^[1-9]\d{0,17}$/.test(ev)) bad('evidence_id is needed (the evidence run that was reviewed)');
  if (!STATUSES.includes(input.status)) bad(`status must be one of ${STATUSES.join(', ')}`);
  if (!text(input.model) || input.model.length > MAX_NAME) bad(`model must be text of 1 to ${MAX_NAME} characters`);
  if (!text(input.prompt_version) || input.prompt_version.length > MAX_NAME) bad(`prompt_version must be text of 1 to ${MAX_NAME} characters`);
  if (typeof input.preview_hash !== 'string' || !/^[0-9a-f]{64}$/.test(input.preview_hash)) bad('preview_hash must be 64 lower-case hex characters');
  let flags = [];
  if (input.flags !== undefined && input.flags !== null) {
    if (!Array.isArray(input.flags) || input.flags.some((f) => !isObj(f) || !text(f.type) || !text(f.field))) bad('flags must be a list of { type, field, text }');
    flags = input.flags.map((f) => ({ type: f.type, field: f.field, text: typeof f.text === 'string' ? f.text : '' }));
  }
  let output = null, plausibility = null, error = null;
  if (input.status === 'ok') {
    if (!isObj(input.output)) bad('an ok review needs the checked output');
    if (!PLAUSIBILITY.includes(input.output.plausibility)) bad(`output.plausibility must be one of ${PLAUSIBILITY.join(', ')}`);
    if (text(input.error)) bad('an ok review has no error text');
    output = input.output; plausibility = input.output.plausibility;
  } else {
    if (!text(input.error) || input.error.length > MAX_ERROR) bad(`an error review needs text of 1 to ${MAX_ERROR} characters saying what went wrong`);
    if (input.output !== undefined && input.output !== null) bad('an error review stores no output');
    error = input.error.trim();
  }
  return { pattern_id: input.pattern_id, version: input.version, evidence_id: ev, status: input.status, output, flags, error, plausibility, model: input.model.trim(), prompt_version: input.prompt_version.trim(), preview_hash: input.preview_hash, created_by: createdBy.trim() };
}

// Appends one AI review. Returns { id, pattern_id, version, evidence_id, status, plausibility, model, created_at }. Nothing is written when any check fails.
async function appendAiReview(pool, input, createdBy) {
  const d = checkReview(input, createdBy);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = (await client.query('SELECT current_version FROM pa_pattern WHERE id = $1 FOR SHARE', [d.pattern_id])).rows[0];   // the share lock keeps a new version from appearing mid-write
    if (!p) fail('not_found', `pattern ${d.pattern_id} does not exist`);
    if (p.current_version !== d.version) fail('stale', `version ${d.version} is not the current version (${p.current_version}); only the current version can be reviewed`);
    const latest = (await client.query('SELECT id::text AS id FROM pa_evidence WHERE pattern_id = $1 AND version = $2 ORDER BY id DESC LIMIT 1', [d.pattern_id, d.version])).rows[0];
    if (!latest) fail('stale', 'this version has no evidence run to review');
    if (latest.id !== d.evidence_id) fail('stale', `evidence run ${d.evidence_id} is not the latest run of this version (latest: ${latest.id}); review the latest run`);
    const r = await client.query(
      'INSERT INTO pa_review_ai (pattern_id, version, evidence_id, status, output, flags, error, plausibility, model, prompt_version, preview_hash, created_by) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12) RETURNING id::text AS id, created_at',
      [d.pattern_id, d.version, d.evidence_id, d.status, d.output === null ? null : JSON.stringify(d.output), JSON.stringify(d.flags), d.error, d.plausibility, d.model, d.prompt_version, d.preview_hash, d.created_by]);
    await client.query('COMMIT');
    return { id: r.rows[0].id, pattern_id: d.pattern_id, version: d.version, evidence_id: d.evidence_id, status: d.status, plausibility: d.plausibility, model: d.model, created_at: r.rows[0].created_at };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// The AI half of the `reviews` loader: async (patternIds) => { [id]: { ai: [...] } }, oldest first. Each row has stale: true when its version is no longer current or its run is no longer the latest run of the current version.
async function aiReviews(pool, ids) {
  const out = {};
  if (!Array.isArray(ids) || !ids.length) return out;
  const r = await pool.query(
    `SELECT r.id::text AS id, r.pattern_id, r.version, r.evidence_id::text AS evidence_id, r.status, r.output, r.flags, r.error, r.plausibility, r.model, r.prompt_version, r.preview_hash, r.created_at, r.created_by,
            (r.version <> p.current_version OR r.evidence_id IS DISTINCT FROM (SELECT max(e.id) FROM pa_evidence e WHERE e.pattern_id = p.id AND e.version = p.current_version)) AS stale
       FROM pa_review_ai r JOIN pa_pattern p ON p.id = r.pattern_id WHERE r.pattern_id = ANY($1::text[]) ORDER BY r.id`, [ids]);   // E4: stale is worked out each time, never stored (the table is append-only)
  for (const row of r.rows) (out[row.pattern_id] = out[row.pattern_id] || { ai: [] }).ai.push(row);
  return out;
}

module.exports = { STATUSES, MAX_ERROR, STATEMENTS, register, checkReview, appendAiReview, aiReviews };

if (require.main === module && process.argv.includes('--selftest')) {
  (async () => {
    const assert = require('assert');
    const { createSchema } = require('./schema');
    const { register: registerRegistry } = require('./registry-schema');
    const s = register(registerRegistry(createSchema()));                 // passes the schema safety check
    assert.throws(() => register(s), /twice/);
    const sql = STATEMENTS.join('\n');
    assert.ok(/CREATE TABLE IF NOT EXISTS pa_review_ai \(/.test(sql) && sql.includes('pa_review_ai_row BEFORE UPDATE OR DELETE') && sql.includes('pa_review_ai_truncate BEFORE TRUNCATE'));
    assert.ok(sql.includes('FOREIGN KEY (evidence_id, pattern_id, version)') && sql.includes("preview_hash ~ '^[0-9a-f]{64}$'"));
    const H = 'a'.repeat(64);
    const out = { plausibility: 'plausible', terminology_check: { result: 'yes', notes: 'ok' }, interpretation: 'x', possible_confounders: [], contradicting_considerations: [], literature_comparison: 'recollection', suggested_followups: [] };
    const good = { pattern_id: 'PAT-000001', version: 2, evidence_id: '9', status: 'ok', output: out, flags: [{ type: 'causal', field: 'interpretation', text: 'causes' }], model: ' m1 ', prompt_version: 'PAR-1', preview_hash: H };
    const c = checkReview(good, ' sita ');
    assert.deepStrictEqual([c.status, c.plausibility, c.error, c.model, c.created_by, c.evidence_id, c.flags.length], ['ok', 'plausible', null, 'm1', 'sita', '9', 1]);
    assert.strictEqual(checkReview({ ...good, evidence_id: 9 }, 'sita').evidence_id, '9');
    const err = checkReview({ ...good, status: 'error', output: undefined, error: ' not valid JSON ' }, 'sita');
    assert.deepStrictEqual([err.status, err.output, err.plausibility, err.error], ['error', null, null, 'not valid JSON']);
    for (const [bad, re] of [[{ ...good, pattern_id: 'x' }, /pattern_id/], [{ ...good, version: 0 }, /version/], [{ ...good, evidence_id: undefined }, /evidence_id/], [{ ...good, status: 'pass' }, /status must be/],
      [{ ...good, output: undefined }, /checked output/], [{ ...good, output: { ...out, plausibility: 'likely' } }, /plausibility/], [{ ...good, error: 'oops' }, /no error text/],
      [{ ...good, status: 'error', output: undefined, error: ' ' }, /error review needs/], [{ ...good, status: 'error', error: 'bad' }, /no output/], [{ ...good, model: ' ' }, /model/], [{ ...good, prompt_version: '' }, /prompt_version/],
      [{ ...good, preview_hash: 'ABC' }, /preview_hash/], [{ ...good, flags: [{ type: 'causal' }] }, /flags/], [null, /object/]]) {
      assert.throws(() => checkReview(bad, 'sita'), (e) => e.code === 'invalid' && re.test(e.message), JSON.stringify(bad).slice(0, 80));
    }
    assert.throws(() => checkReview(good, ' '), /signed-in/);
    // transaction shape with a fake pool
    const run = (o) => {
      const sent = []; let released = 0, args = null;
      const client = { query: async (q, a) => {
        sent.push(q.split(' ').slice(0, 3).join(' '));
        if (q.startsWith('SELECT current_version')) return { rows: o.pattern === null ? [] : [o.pattern || { current_version: 2 }] };
        if (q.startsWith('SELECT id::text')) return { rows: o.latest === null ? [] : [{ id: o.latest || '9' }] };
        if (q.startsWith('INSERT')) { args = a; return { rows: [{ id: '5', created_at: new Date(0) }] }; }
        return { rows: [] };
      }, release: () => { released += 1; } };
      return { sent, get released() { return released; }, get args() { return args; }, pool: { connect: async () => client } };
    };
    let t = run({}); const ok = await appendAiReview(t.pool, good, 'sita');
    assert.deepStrictEqual([ok.id, ok.pattern_id, ok.version, ok.evidence_id, ok.status, ok.plausibility, ok.model], ['5', 'PAT-000001', 2, '9', 'ok', 'plausible', 'm1']);
    assert.deepStrictEqual(t.sent, ['BEGIN', 'SELECT current_version FROM', 'SELECT id::text AS', 'INSERT INTO pa_review_ai', 'COMMIT']); assert.strictEqual(t.released, 1);
    assert.strictEqual(JSON.parse(t.args[4]).plausibility, 'plausible');
    const refused = async (o, input, code) => { const r = run(o); await assert.rejects(appendAiReview(r.pool, input, 'sita'), (e) => e.code === code); assert.ok(r.sent.includes('ROLLBACK') && !r.sent.includes('COMMIT') && !r.sent.some((x) => x.startsWith('INSERT')) && r.released === 1); };
    await refused({ pattern: null }, good, 'not_found');
    await refused({ pattern: { current_version: 3 } }, good, 'stale');
    await refused({ latest: '12' }, good, 'stale');
    await refused({ latest: null }, good, 'stale');
    t = run({}); await appendAiReview(t.pool, { ...good, status: 'error', output: undefined, error: 'reply was not JSON' }, 'sita');
    assert.strictEqual(t.args[4], null); assert.strictEqual(t.args[7], null); assert.strictEqual(t.args[6], 'reply was not JSON');   // an error row stores no output and no plausibility
    t = run({}); await assert.rejects(appendAiReview(t.pool, { ...good, status: 'nope' }, 'sita'), /status/); assert.deepStrictEqual(t.sent, []);   // a bad input never reaches SQL
    assert.deepStrictEqual(await aiReviews({ query: async () => { throw new Error('no SQL expected'); } }, []), {});
    const rows = [{ id: '1', pattern_id: 'PAT-000001' }, { id: '2', pattern_id: 'PAT-000002' }, { id: '3', pattern_id: 'PAT-000001' }];
    const g = await aiReviews({ query: async () => ({ rows }) }, ['PAT-000001', 'PAT-000002']);
    assert.deepStrictEqual(g['PAT-000001'].ai.map((x) => x.id), ['1', '3']);
    console.log('ai-review.js selftest: ok');
  })().catch((e) => { console.error(e); process.exit(1); });
}
