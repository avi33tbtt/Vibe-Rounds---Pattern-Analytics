// VibeRounds Pattern Analytics: AI review input and output rules (row E1, plan section 5.5, PD-13, PD-8, PD-9). Pure functions, no network, no database.
// - buildInput() makes the AGGREGATE-ONLY request body for one pattern version and one evidence run: definition and codes, counts and effect sizes (already masked), time summary,
//   missingness and limitations. It refuses anything that looks patient-level (sample_refs, patient ids, dates of birth, nested rows) and anything oversized.
// - checkOutput() checks the model's reply: exact JSON shape, allowed words, every code it mentions is in the input, and a phrase check that FLAGS causal wording and citation-like text.
//   A bad reply is { ok: false, errors } (the caller stores an error row, never a silent pass). A flag does not reject the reply: it is shown with it.
// - INSTRUCTIONS is demo content until the content owner reviews it (PD-8). The model's output is advisory only: it can never approve a pattern.
// Self-test: node ai-review-schema.js --selftest
'use strict';
const { describe } = require('./cascade-def');

const PROMPT_VERSION = 'PAR-1';
const PLAUSIBILITY = Object.freeze(['plausible', 'questionable', 'implausible', 'cannot_judge']);
const TERMINOLOGY = Object.freeze(['yes', 'no', 'partly']);
const KEYS = Object.freeze(['plausibility', 'terminology_check', 'interpretation', 'possible_confounders', 'contradicting_considerations', 'literature_comparison', 'suggested_followups']);
const STANDARD_LIMITATIONS = Object.freeze(['Crude statistics: confounding is not adjusted.', 'Selection: the data are not a random sample.', 'Coding practice differs between sites and over time.', 'Missing data can change the result.', 'Many patterns were tried: a chance finding is possible.']);   // PD-9
const MAX = Object.freeze({ input_bytes: 16384, string: 80, list: 50, depth: 4, interpretation: 1500, note: 600, item: 400, items: 8, literature: 1500 });

const INSTRUCTIONS = [
  'You are helping a clinician review a statistical pattern found in aggregate health data. Your answer is advisory only: you cannot approve or verify anything.',
  'Use only the information in the input. Do not mention any medical code that is not in the input.',
  'Describe association and order, never cause: do not write that one thing causes, leads to or results in another.',
  'Reply with one JSON object and nothing else, with exactly these keys: plausibility (plausible, questionable, implausible or cannot_judge); terminology_check ({ result: yes, no or partly, notes }); interpretation; possible_confounders (list); contradicting_considerations (list); literature_comparison (text; it is your recollection, not verified citations); suggested_followups (list).',
].join('\n');   // demo content (PD-8)

const OUTPUT_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: KEYS,
  properties: {
    plausibility: { enum: PLAUSIBILITY },
    terminology_check: { type: 'object', additionalProperties: false, required: ['result', 'notes'], properties: { result: { enum: TERMINOLOGY }, notes: { type: 'string', maxLength: MAX.note } } },
    interpretation: { type: 'string', minLength: 1, maxLength: MAX.interpretation },
    possible_confounders: { type: 'array', maxItems: MAX.items, items: { type: 'string', maxLength: MAX.item } },
    contradicting_considerations: { type: 'array', maxItems: MAX.items, items: { type: 'string', maxLength: MAX.item } },
    literature_comparison: { type: 'string', maxLength: MAX.literature },
    suggested_followups: { type: 'array', maxItems: MAX.items, items: { type: 'string', maxLength: MAX.item } },
  },
});

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const PATIENT_KEY = /(^|[^a-z])(patient_?ids?|subject|mrn|dob|birth|address|phone|email|resource_?refs?|sample_?refs?|names?)([^a-z]|$)/i;

// A value that may go to the model: numbers, short strings (a masked count such as "<5" is one), booleans, null, and small lists and objects of those.
function clean(v, where, depth = 0) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') { if (!Number.isFinite(v)) fail(`${where} is not a finite number`); return v; }
  if (typeof v === 'string') { if (v.length > MAX.string) fail(`${where} is a long text; only short values go to the model`); return v; }
  if (depth >= MAX.depth) fail(`${where} is nested too deeply`);
  if (Array.isArray(v)) { if (v.length > MAX.list) fail(`${where} has more than ${MAX.list} entries`); return v.map((x, i) => clean(x, `${where}[${i}]`, depth + 1)); }
  if (isObj(v)) {
    const o = {};
    for (const k of Object.keys(v)) { if (PATIENT_KEY.test(k)) fail(`${where}.${k} looks patient-level and is not sent`); if (v[k] !== undefined) o[k] = clean(v[k], `${where}.${k}`, depth + 1); }
    return o;
  }
  return fail(`${where} has a value that cannot be sent`);
}

function collectCodes(def, out = new Map()) {   // every { system, code } in a definition, wherever it sits
  if (Array.isArray(def)) def.forEach((x) => collectCodes(x, out));
  else if (isObj(def)) {
    if (typeof def.code === 'string' && def.code) out.set(`${def.system || ''}|${def.code}`, { system: def.system || '', code: def.code });
    Object.keys(def).forEach((k) => collectCodes(def[k], out));
  }
  return out;
}

// pattern: { id, kind, version, title, definition }; evidence: { stats, stat_status, missingness?, time_summary?, sample_refs? }; labels: optional { code: display text }.
// Returns { input, codes }; codes is the list of code strings the reply may mention. Throws an Error with code 'invalid' when the data may not be sent.
function buildInput(pattern, evidence, labels = {}) {
  if (!isObj(pattern) || !isObj(pattern.definition)) fail('pattern needs an id, kind, version and definition');
  if (typeof pattern.id !== 'string' || !pattern.id || typeof pattern.kind !== 'string' || !Number.isInteger(pattern.version)) fail('pattern needs an id, kind, version and definition');
  if (!isObj(evidence) || !isObj(evidence.stats) || typeof evidence.stat_status !== 'string' || !evidence.stat_status) fail('evidence needs stats and a stat_status');
  if (evidence.sample_refs !== undefined && evidence.sample_refs !== null) fail('sample_refs are resource references and are never sent');
  const defn = clean(pattern.definition, 'definition');
  const codes = [...collectCodes(defn).values()].map((c) => ({ ...c, display: (labels && labels[c.code]) || null }));
  const { limitations, ...stats } = evidence.stats;
  const own = Array.isArray(limitations) ? limitations.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.slice(0, MAX.item)) : [];
  let wording = null;
  if (pattern.kind === 'sequence') { try { wording = describe(defn, labels); } catch (e) { wording = null; } }   // plain "followed by" wording (PD-9); other kinds are sent as the definition only
  const input = {
    prompt_version: PROMPT_VERSION,
    pattern: { id: pattern.id, kind: pattern.kind, version: pattern.version, title: typeof pattern.title === 'string' ? pattern.title.slice(0, MAX.string * 2) : '', wording, definition: defn, codes },
    evidence: { stat_status: evidence.stat_status, stats: clean(stats, 'stats'), missingness: clean(evidence.missingness === undefined ? null : evidence.missingness, 'missingness'), time_summary: clean(evidence.time_summary === undefined ? null : evidence.time_summary, 'time_summary') },
    limitations: own.length ? own : [...STANDARD_LIMITATIONS],
  };
  if (Buffer.byteLength(JSON.stringify(input)) > MAX.input_bytes) fail(`the request is larger than ${MAX.input_bytes} bytes`);
  return { input, codes: codes.map((c) => c.code) };
}

// ---- the reply ----
const CODE_LIKE = /\b\d{5,}\b|\b\d{1,5}-\d\b|\b[A-Z]\d{2}\.\d{1,4}\b/g;   // SNOMED-like, LOINC-like, dotted ICD-like
const CAUSAL = /\b(causes?|caused|causing|causal(?:ly)?|leads? to|led to|leading to|results? in|resulted in|due to|because of|triggers?|triggered|induces?|induced|responsible for|proves?|proven)\b/gi;
const NEGATION = /\b(not|no|never|cannot|can't|cannot|without|nor|neither)\b[^.;]{0,30}$/i;
const CITATION = /\bdoi:|\b10\.\d{4,}\/|\bPMID\b|\bet al\b/i;

function strings(out) {   // every free-text field with its name
  const t = out.terminology_check;
  return [['interpretation', out.interpretation], ['terminology_check.notes', t && t.notes], ['literature_comparison', out.literature_comparison],
    ...['possible_confounders', 'contradicting_considerations', 'suggested_followups'].flatMap((k) => (Array.isArray(out[k]) ? out[k].map((s, i) => [`${k}[${i}]`, s]) : []))].filter((p) => typeof p[1] === 'string');
}

// reply: the model's text (one JSON object, optionally in one ``` fence) or an already parsed object. input: what buildInput() returned (its `input` and `codes`), or just { codes, input }.
// Returns { ok, errors, flags, output }: flags = [{ type: 'causal'|'citation_like', field, text }].
function checkOutput(reply, built) {
  const errors = [], flags = [];
  let out = reply;
  if (typeof reply === 'string') {
    const m = reply.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
    try { out = JSON.parse(m ? m[1] : reply.trim()); } catch (e) { return { ok: false, errors: ['the reply is not valid JSON'], flags, output: null }; }
  }
  if (!isObj(out)) return { ok: false, errors: ['the reply must be one JSON object'], flags, output: null };
  for (const k of Object.keys(out)) if (!KEYS.includes(k)) errors.push(`unknown key: ${k}`);
  for (const k of KEYS) if (out[k] === undefined) errors.push(`missing key: ${k}`);
  if (out.plausibility !== undefined && !PLAUSIBILITY.includes(out.plausibility)) errors.push(`plausibility must be one of ${PLAUSIBILITY.join(', ')}`);
  const t = out.terminology_check;
  if (t !== undefined) {
    if (!isObj(t)) errors.push('terminology_check must be an object');
    else {
      for (const k of Object.keys(t)) if (k !== 'result' && k !== 'notes') errors.push(`unknown key: terminology_check.${k}`);
      if (!TERMINOLOGY.includes(t.result)) errors.push(`terminology_check.result must be one of ${TERMINOLOGY.join(', ')}`);
      if (typeof t.notes !== 'string' || t.notes.length > MAX.note) errors.push(`terminology_check.notes must be text up to ${MAX.note} characters`);
    }
  }
  if (out.interpretation !== undefined && (typeof out.interpretation !== 'string' || !out.interpretation.trim() || out.interpretation.length > MAX.interpretation)) errors.push(`interpretation must be text of 1 to ${MAX.interpretation} characters`);
  if (out.literature_comparison !== undefined && (typeof out.literature_comparison !== 'string' || out.literature_comparison.length > MAX.literature)) errors.push(`literature_comparison must be text up to ${MAX.literature} characters`);
  for (const k of ['possible_confounders', 'contradicting_considerations', 'suggested_followups']) {
    if (out[k] === undefined) continue;
    if (!Array.isArray(out[k]) || out[k].length > MAX.items || out[k].some((s) => typeof s !== 'string' || !s.trim() || s.length > MAX.item)) errors.push(`${k} must be a list of up to ${MAX.items} texts of up to ${MAX.item} characters`);
  }
  if (errors.length) return { ok: false, errors, flags, output: null };
  // every code the reply mentions must be in the input (a number that the input itself contains, such as a count, is fine)
  const known = new Set([...(built.codes || []).map((c) => String(c).toLowerCase())]);
  for (const m of JSON.stringify(built.input || {}).match(CODE_LIKE) || []) known.add(m.toLowerCase());
  for (const [field, s] of strings(out)) {
    for (const m of s.match(CODE_LIKE) || []) if (!known.has(m.toLowerCase())) errors.push(`${field} mentions code ${m}, which is not in the input`);
    for (const m of s.matchAll(CAUSAL)) { if (!NEGATION.test(s.slice(Math.max(0, m.index - 40), m.index))) flags.push({ type: 'causal', field, text: m[0].toLowerCase() }); }
    if (field === 'literature_comparison' && CITATION.test(s)) flags.push({ type: 'citation_like', field, text: 'citation-like text; model recollection, not a verified citation' });
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)], flags, output: null };
  return { ok: true, errors: [], flags, output: out };
}

module.exports = { PROMPT_VERSION, PLAUSIBILITY, TERMINOLOGY, KEYS, STANDARD_LIMITATIONS, MAX, INSTRUCTIONS, OUTPUT_SCHEMA, buildInput, checkOutput };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const S = 'http://snomed.info/sct';
  const el = (code) => ({ system: S, code });
  const pattern = { id: 'PAT-000001', kind: 'sequence', version: 2, title: 'Diabetes then CKD', definition: { schema_version: 1, kind: 'sequence', steps: [el('44054006'), el('709044004')], window: 730 } };
  const evidence = { stat_status: 'ok', stats: { exposed: 42, with_outcome: '<5', odds_ratio: 2.5 }, missingness: { lab: 0.1 }, time_summary: { median_days: 120 } };
  const built = buildInput(pattern, evidence, { 44054006: 'diabetes', 709044004: 'CKD' });
  assert.deepStrictEqual(built.codes.sort(), ['44054006', '709044004']);
  assert.match(built.input.pattern.wording, /diabetes, followed by CKD within 730 days/);
  assert.deepStrictEqual(built.input.limitations, STANDARD_LIMITATIONS);
  for (const [bad, re] of [[{ ...evidence, sample_refs: [] }, /sample_refs/], [{ ...evidence, stats: { patient_id: 'x' } }, /patient-level/], [{ ...evidence, stats: { a: { b: { c: { d: { e: 1 } } } } } }, /nested/], [{ ...evidence, stats: { a: 'x'.repeat(81) } }, /long text/],
    [{ ...evidence, stats: { rows: [{ dob: '1990' }] } }, /patient-level/], [{ ...evidence, stats: { n: Infinity } }, /finite/], [{ stat_status: '', stats: {} }, /stat_status/]]) assert.throws(() => buildInput(pattern, bad), (e) => e.code === 'invalid' && re.test(e.message), re.source);
  assert.throws(() => buildInput({ ...pattern, definition: null }, evidence), /definition/);
  const good = { plausibility: 'plausible', terminology_check: { result: 'yes', notes: 'Codes 44054006 and 709044004 match.' }, interpretation: 'CKD codes follow diabetes codes in 42 patients; this shows order, not cause.', possible_confounders: ['Age'], contradicting_considerations: [], literature_comparison: 'I recall related reports; this is my recollection.', suggested_followups: ['Stratify by age'] };
  let r = checkOutput(good, built);
  assert.deepStrictEqual([r.ok, r.errors, r.flags], [true, [], []]);
  assert.strictEqual(checkOutput('```json\n' + JSON.stringify(good) + '\n```', built).ok, true);   // one fence is accepted
  for (const [reply, re] of [['not json', /not valid JSON/], ['[]', /one JSON object/], [{ ...good, extra: 1 }, /unknown key/], [{ ...good, plausibility: 'likely' }, /plausibility/], [{ ...good, interpretation: ' ' }, /interpretation/],
    [{ ...good, terminology_check: { result: 'maybe', notes: '' } }, /result/], [{ ...good, possible_confounders: 'Age' }, /possible_confounders/], [{ ...good, suggested_followups: Array(9).fill('x') }, /suggested_followups/],
    [{ ...good, interpretation: 'Code 38341003 is also involved.' }, /38341003.*not in the input/], [{ ...good, terminology_check: { result: 'yes', notes: 'LOINC 4548-4 fits.' } }, /4548-4/], [{ ...good, possible_confounders: ['E11.9 coding'] }, /E11\.9/]]) {
    r = checkOutput(reply, built);
    assert.strictEqual(r.ok, false, String(reply));
    assert.ok(r.errors.some((m) => re.test(m)), `${re} in ${r.errors}`);
  }
  const missing = { ...good }; delete missing.interpretation;
  assert.ok(checkOutput(missing, built).errors.includes('missing key: interpretation'));
  r = checkOutput({ ...good, interpretation: 'Diabetes causes CKD in this group.', possible_confounders: ['It does not cause CKD by itself', 'Results in a bias'] }, built);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.flags.map((f) => [f.type, f.field, f.text]), [['causal', 'interpretation', 'causes'], ['causal', 'possible_confounders[1]', 'results in']]);   // the negated phrase is not flagged
  r = checkOutput({ ...good, literature_comparison: 'See Smith et al. 2019, doi:10.1000/x.' }, built);
  assert.deepStrictEqual(r.flags.map((f) => f.type), ['citation_like']);
  assert.strictEqual(checkOutput({ ...good, interpretation: 'There were 42 exposed patients and 120 days.' }, built).ok, true);   // numbers from the input are fine
  assert.ok(INSTRUCTIONS.includes('advisory only') && OUTPUT_SCHEMA.required.length === 7);
  console.log('ai-review-schema selftest: ok');
}
