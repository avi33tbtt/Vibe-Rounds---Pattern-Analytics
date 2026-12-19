// Rows N5a to N5c tests: Test Your Cascade tab. Run: node --test test/cascade-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:cascade -->'), html.indexOf('<!-- END:cascade -->'));
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("'tc-batch'"));
const S = 'http://snomed.info/sct';

const watchBlock = html.slice(html.indexOf('// BEGIN:watchjob'), html.indexOf('// END:watchjob'));   // the shared progress widget (PJ4) lives in an earlier script block
const elementDataBlock = html.slice(html.indexOf('/* BEGIN:element-data */'), html.indexOf('/* END:element-data */'));

// A very small stand-in for the DOM: only what the tab's script uses.
class Node {
  constructor() { this.children = []; this.on = {}; this.value = ''; this.text = ''; this.hidden = false; this.disabled = false; this.attrs = {}; this.max = 1; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }
  addEventListener(type, fn) { this.on[type] = fn; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute() {}
}
const tick = () => new Promise((r) => setImmediate(r));
let exampleRuns = [], examplePair = '';   // what GET /api/elements/cascade-examples answers in the stand-in page
// Row PJ7: Run posts to /api/cascade/test/start and follows the job. `reply()` is the run's answer: an error is returned as the start answer; a good
// answer becomes a job that `job()` reports (default: done at once with that answer as the result).
function page(reply, job, labs, exJob, saveJob) {
  const ids = {}, sent = [], urls = [], jobCalls = [];
  let good = null, exGood = null, saveGood = null;
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node()), createElement: () => new Node() };
  const fetch = async (url, opts) => {
    if (url === '/api/elements/batches') return { ok: true, json: async () => ({ batches: ['demo'] }) };
    if (url.startsWith('/api/elements/missingness?')) { urls.push(url); return { ok: true, json: async () => ({ missingness: [{ resource: 'Condition', total: 30, no_time: 2, no_code: 0, numeric_values: 0, no_unit: 0 }] }) }; }
    if (url.startsWith('/api/elements/cascade-examples?')) { urls.push(url); return { ok: true, json: async () => ({ examples: exampleRuns, pair: examplePair }) }; }
    if (url.startsWith('/api/elements/labs?')) return labs ? { ok: true, status: 200, json: async () => ({ success: true, labs: labs() }) } : { ok: false, status: 500, json: async () => ({}) };
    if (url.startsWith('/api/elements?')) { urls.push(url); return { ok: true, json: async () => ({ elements: ['1', '2', '3'].map((code) => ({ system: S, code, display: `c${code}` })) }) }; }
    if (url.startsWith('/api/jobs/')) {
      jobCalls.push({ url, method: (opts && opts.method) || 'GET' });
      if (opts && opts.method === 'POST') return { ok: true, status: 200, json: async () => ({ success: true }) };
      if (url.endsWith('/j3')) return saveJob ? saveJob() : { ok: true, status: 200, json: async () => ({ success: true, job: { state: 'done', done: 18, total: 18, step: 'save', result: await saveGood.json() } }) };
      if (url.endsWith('/j2')) return exJob ? exJob() : { ok: true, status: 200, json: async () => ({ success: true, job: { state: 'done', done: 17, total: 17, step: 'analyze', result: await exGood.json() } }) };
      if (job) return job();
      return { ok: true, status: 200, json: async () => ({ success: true, job: { state: 'done', done: 17, total: 17, step: 'analyze', result: await good.json() } }) };
    }
    sent.push({ url, body: JSON.parse(opts.body) });
    const r = reply();
    if (url === '/api/cascade/save/start') {   // row PJ12e: Save as Draft is a job too (j3)
      if (!r.ok) return r;
      saveGood = r;
      return { ok: true, status: 202, json: async () => ({ success: true, job_id: 'j3' }) };
    }
    if (url === '/api/cascade/examples/start') {   // row PJ12c: the examples are a job too (j2)
      if (!r.ok) return r;
      exGood = r;
      return { ok: true, status: 202, json: async () => ({ success: true, job_id: 'j2' }) };
    }
    if (url !== '/api/cascade/test/start' || !r.ok) return r;
    good = r;
    return { ok: true, status: 202, json: async () => ({ success: true, job_id: 'j1' }) };
  };
  const ctx = vm.createContext({ document, fetch, Promise, Date, JSON, Object, encodeURIComponent, window: {}, setTimeout: () => 0, clearTimeout: () => {} });   // no real timers: a running job is polled once
  vm.runInContext(elementDataBlock, ctx);   // the shared cache the tab reads through (PF5a)
  vm.runInContext(watchBlock, ctx);
  vm.runInContext(script, ctx);
  const $ = document.getElementById;
  // row n of a list: [title, code label, op label, value label, unit label, episodes label, remove]
  const set = (list, n, i, v) => { const c = $(list).children[n].children[i].children[0]; c.value = v; c.on.input(); };
  const open = async () => { $('tab-cascade').on.click(); for (let i = 0; i < 4; i++) await tick(); };
  return { $, sent, urls, jobCalls, set, open, win: ctx.window };
}
const key = (code) => JSON.stringify([S, code]);

test('the panel has a batch picker, a cohort area and a step builder of 2 to 4 steps', async () => {
  for (const id of ['tc-batch', 'tc-status', 'tc-cohort', 'tc-steps']) assert.ok(panel.includes(`id="${id}"`), id);
  const p = page();
  await p.open();
  assert.strictEqual(p.$('tc-steps').children.length, 2);
  assert.match(p.$('tc-steps').children[0].textContent, /Step 1.*c1 \(sct 1\)/);
  p.$('tc-add-step').on.click(); p.$('tc-add-step').on.click();
  assert.strictEqual(p.$('tc-steps').children.length, 4);
  assert.strictEqual(p.$('tc-add-step').disabled, true);
});

// The pure builder, taken out of the page.
const block = script.slice(script.indexOf('// BEGIN:tc-build'), script.indexOf('// END:tc-build'));
const { build, describe } = vm.runInNewContext(`(function () {\n${block}\nreturn { build: build, describe: describe }; })()`);
const row = (code, more) => ({ key: code ? key(code) : '', op: '', value: '', unit: '', episodes: '1', ...more });
const form = (more) => ({ cohort: [row('1')], steps: [row('2', { episodes: '2' }), row('3', { op: '>', value: '6.5', unit: '%' })], window: 'd365', days: '', gap: '180', ageMin: '', ageMax: '', sex: '', ...more });
const plain = (x) => JSON.parse(JSON.stringify(x));

test('the page builds what cascade-def.js accepts, with the same wording', () => {
  const server = require('../cascade-def');
  const h = plain(build(form()).hypothesis);
  assert.ok(server.validateHypothesis(h).ok);
  assert.strictEqual(describe(h, { 2: 'high BP' }), server.describe(h, { 2: 'high BP' }));
  const c = plain(build(form({ window: 'custom', days: '400', ageMin: '40', sex: 'female' })).hypothesis);
  assert.ok(server.validateHypothesis(c).ok);
  assert.match(describe(c, {}), /within 400 days.*pre-specified.*Limited to age 40 or more, sex female\./);
});

test('the page refuses what cascade-def.js refuses', () => {
  const bad = [{ steps: [row('2'), row('2')] }, { steps: [row('1'), row('3')] }, { steps: [row('2'), row('')] }, { gap: '400' },
    { window: 'custom', days: '' }, { ageMin: '50', ageMax: '40' }, { steps: [row('2', { op: '>', value: '6' }), row('3')] }, { steps: [row('2', { episodes: '0' }), row('3')] }];
  for (const b of bad) {
    const out = build(form(b));
    assert.strictEqual(out.hypothesis, null, JSON.stringify(b));
    assert.ok(out.errors.length, JSON.stringify(b));
  }
});

test('the preview follows the fields', async () => {
  const p = page();
  await p.open();
  assert.match(p.$('tc-errors').textContent, /Step 1: choose a code/);
  p.set('tc-steps', 0, 1, key('1')); p.set('tc-steps', 1, 1, key('2'));
  assert.match(p.$('tc-words').textContent, /c1, followed by c2 within 365 days\. pre-specified/);
});

const answer = { success: true, total: 20, eligible: 12, by_class: { complete: '<5', partial: 6, alternative_order: 0, not_followed_up: '<5', no_first_step: '<5', excluded: 8 },
  excluded_by_reason: { cohort_missing: 8 }, partial_by_stop: { 1: 6 },
  intervals: { patients: '<5', gaps: [{ n_measured: '<5', n_not_measurable: '<5', median: null, q1: null, q3: null, min: null, max: null }], span: { n_measured: 7, n_not_measurable: '<5', median: 45, q1: 30, q3: 60, min: 10, max: 90 } },
  strength: { status: 'insufficient_data', table: { a: '<5', b: 6, c: '<5', d: 9 }, left_out: { not_followed_up: '<5', alternative_order: '<5', excluded: 8, unexposed_undated: '<5' }, measures: null },
  alternative_orders: [{ order: [0, 1], is_original: true, by_class: { complete: '<5', partial: 6 }, strength: { measures: null } },
    { order: [1, 0], is_original: false, by_class: { complete: 7, partial: 5 }, strength: { measures: { odds_ratio: 18, or_ci95: [5.1234, 63.2] } } }],
  limitations: ['An association in this dataset, not a cause (PD-9).'] };
async function ran(reply, job) {
  const p = page(reply, job);
  await p.open();
  p.set('tc-steps', 0, 1, key('1')); p.set('tc-steps', 1, 1, key('2'));
  p.$('tc-run').on.click();
  for (let i = 0; i < 4; i++) await tick();
  return p;
}

test('Run starts a job with the batch and hypothesis and shows counts with denominators, <5 as is', async () => {
  const p = await ran(() => ({ ok: true, status: 200, json: async () => answer }));
  assert.strictEqual(p.sent[0].url, '/api/cascade/test/start');
  assert.strictEqual(p.sent[0].body.batch, 'demo');
  assert.ok(require('../cascade-def').validateHypothesis(p.sent[0].body.hypothesis).ok);
  assert.match(p.$('tc-eligible').textContent, /12 of 20/);
  assert.match(p.$('tc-classes').textContent, /Complete <5 12 eligible/);
  assert.match(p.$('tc-excluded').textContent, /Cohort requirement not recorded: 8/);
  assert.match(p.$('tc-partial').textContent, /Before step 2: 6/);
  assert.strictEqual(p.$('tc-result').hidden, false);
  p.set('tc-steps', 1, 1, key('3'));
  assert.strictEqual(p.$('tc-result').hidden, true, 'a changed hypothesis clears the old result');
});

test('errors are shown in plain words', async () => {
  const p = await ran(() => ({ ok: false, status: 503, json: async () => ({ success: false, error: 'The database is not available.' }) }));
  assert.match(p.$('tc-run-status').textContent, /database is not available/);
  assert.strictEqual(p.$('tc-run').disabled, false);
});

test('intervals, strength, other orders, data quality and limitations are shown; withheld numbers are not guessed', async () => {
  const p = await ran(() => ({ ok: true, status: 200, json: async () => answer }));
  assert.match(p.$('tc-gaps').textContent, /Step 1 to step 2 <5 withheld withheld withheld <5/);
  assert.match(p.$('tc-gaps').textContent, /First to last step 7 45 30 to 60 10 to 90/);
  assert.match(p.$('tc-strength').textContent, /Insufficient data.*withheld/);
  assert.match(p.$('tc-two').textContent, /Step 1 recorded <5 6/);
  assert.match(p.$('tc-orders').textContent, /Step 2, then Step 1 7 5 18 \(5\.12 to 63\.2\)/);
  assert.match(p.$('tc-quality').textContent, /Condition 30 2 0 0 0/);
  assert.match(p.$('tc-limits').textContent, /not a cause/);
});

const found = { success: true, groups: { supporting: [{ class: 'complete', stopped_at: null, steps: [{ date: '2020-01-01' }, { date: '2020-02-01' }] }],
  contradicting: [{ class: 'partial', stopped_at: 1, steps: [{ date: '2020-03-01' }, null] }], incomplete: [] } };
async function shown(status, body, button = 'tc-show') {
  let first = true;
  const p = await ran(() => { const run = first; first = false; return { ok: run || status === 200, status: run ? 200 : status, json: async () => (run ? answer : body) }; });
  p.$(button).on.click();
  for (let i = 0; i < 4; i++) await tick();
  return p;
}

test('the button shows three groups of examples, cleared when a field changes', async () => {
  const p = await shown(200, found);
  assert.strictEqual(p.sent[1].url, '/api/cascade/examples/start');
  assert.deepStrictEqual(p.sent[1].body, p.sent[0].body);
  assert.strictEqual(p.$('tc-examples').children.length, 3);
  const text = p.$('tc-examples').textContent;
  assert.match(text, /Supporting.*Step 1: 2020-01-01; Step 2: 2020-02-01/);
  assert.match(text, /Step 2: not recorded \(step 2 not reached in time\)/);
  assert.match(text, /Not followed up long enough None\./);
  p.set('tc-steps', 1, 1, key('3'));
  assert.strictEqual(p.$('tc-examples').children.length, 0);
});

test('a refused examples request says so in plain words', async () => {
  const p = await shown(403, { success: false, error: 'Your role is not allowed to do this.' });
  assert.match(p.$('tc-ex-status').textContent, /Only an administrator/);
  assert.strictEqual(p.$('tc-examples').children.length, 0);
});

test('PF5b: the tab asks for the dictionary and missingness parts, never the whole answer, and quality rows still show', async () => {
  const p = page();
  await p.open();
  assert.deepStrictEqual(p.urls.filter((u) => !u.includes('cascade-examples')).sort(), ['/api/elements/missingness?batch=demo', '/api/elements?batch=demo&parts=dictionary']);
  assert.strictEqual(p.$('tc-steps').children.length, 2);
  assert.match(p.$('tc-steps').children[0].textContent, /c1 \(sct 1\)/);
  assert.ok(!/fetch\('\/api\/elements(?!\/cascade-examples)/.test(script));
});

// Row PJ7: progress, cancel and the ways a job can end.
const running = (done) => () => ({ ok: true, status: 200, json: async () => ({ success: true, job: { state: 'running', done, total: 17, step: 'load' } }) });
const ended = (state, extra) => () => ({ ok: true, status: 200, json: async () => ({ success: true, job: { state, ...extra } }) });
const ok = () => ({ ok: true, status: 200, json: async () => answer });

test('PJ7: the panel has a progress host; Run stays off while the job runs, which shows "load: n of N" and Cancel', async () => {
  assert.ok(panel.includes('id="tc-progress"'));
  const p = await ran(ok, running(2));
  assert.strictEqual(p.$('tc-run').disabled, true);
  assert.match(p.$('tc-run-status').textContent, /Running as a job/);
  assert.match(p.$('tc-progress').textContent, /load: 2 of 17/);
  assert.strictEqual(p.$('tc-result').hidden, true, 'no result before the job is done');
  assert.ok(p.$('tc-progress').children.some((c) => c.text === 'Cancel'));
});

test('PJ7: Cancel stops the job and no result is shown', async () => {
  let state = 'running';
  const p = await ran(ok, () => ({ ok: true, status: 200, json: async () => ({ success: true, job: state === 'running' ? { state, done: 3, total: 17, step: 'load' } : { state } }) }));
  const cancel = p.$('tc-progress').children.find((c) => c.text === 'Cancel');
  cancel.on.click(); state = 'cancelled';
  assert.deepStrictEqual(p.jobCalls.filter((c) => c.method === 'POST'), [{ url: '/api/jobs/j1/cancel', method: 'POST' }]);
});

test('PJ7: cancelled, failed, lost and unknown jobs end in plain words, enable Run again and show no result', async () => {
  for (const [state, extra, re] of [['cancelled', {}, /Cancelled/], ['failed', { error: 'CASCADE_FAILED' }, /failed \(CASCADE_FAILED\)/], ['lost', {}, /restarted/]]) {
    const p = await ran(ok, ended(state, extra));
    assert.match(p.$('tc-run-status').textContent, re, state);
    assert.strictEqual(p.$('tc-run').disabled, false, state);
    assert.strictEqual(p.$('tc-result').hidden, true, state);
  }
  const gone = await ran(ok, () => ({ ok: false, status: 404, json: async () => ({ success: false }) }));
  assert.match(gone.$('tc-run-status').textContent, /does not know this job/);
});

test('PJ7: too many jobs and other start errors are shown as sent; no job is watched', async () => {
  const p = await ran(() => ({ ok: false, status: 429, json: async () => ({ success: false, code: 'TOO_MANY_JOBS', error: 'Too many jobs are running. Wait for one to finish or cancel it.' }) }));
  assert.match(p.$('tc-run-status').textContent, /Too many jobs/);
  assert.strictEqual(p.$('tc-run').disabled, false);
  assert.strictEqual(p.jobCalls.length, 0);
});

test('PJ7: changing a field while the job runs cancels it and drops its answer', async () => {
  const p = await ran(ok, running(4));
  p.set('tc-steps', 1, 1, key('3'));
  assert.deepStrictEqual(p.jobCalls.filter((c) => c.method === 'POST'), [{ url: '/api/jobs/j1/cancel', method: 'POST' }]);
  assert.strictEqual(p.$('tc-progress').children.length, 0);
  assert.strictEqual(p.$('tc-run-status').textContent, '');
  assert.strictEqual(p.$('tc-result').hidden, true);
});

// Row N14: the Unit box suggests the units the batch uses for the chosen code.
const LAB = (code, units) => ({ resource: 'Observation', system: S, code, flags: {}, range_sources: {}, ...(units === undefined ? {} : { units }) });
const stepBox = (p, n) => p.$('tc-steps').children[n].children;   // 7 is the datalist, 8 the note (after the remove button)

test('N14: choosing a code suggests its units, most used first, with counts; nothing is filled in', async () => {
  const p = page(() => ({ ok: false, status: 500, json: async () => ({}) }), undefined, () => [LAB('1', [{ unit: 'mmol/L', n: 40 }, { unit: 'mg/dL', n: '<5' }]), LAB('2', [{ unit: 'g/dL', n: 12 }])]);
  await p.open();
  p.set('tc-steps', 0, 1, key('1'));
  const box = stepBox(p, 0), unit = box[4].children[0];
  assert.deepStrictEqual(box[7].children.map((o) => [o.value, o.textContent]), [['mmol/L', 'mmol/L (40)'], ['mg/dL', 'mg/dL (<5)']]);
  assert.strictEqual(unit.attrs.list, box[7].id); assert.strictEqual(unit.value, '');
  assert.match(box[8].textContent, /mmol\/L \(40\), mg\/dL \(<5\)/);
  assert.match(box[8].textContent, /more than one unit.*no conversion/);
  p.set('tc-steps', 0, 1, key('2'));
  assert.deepStrictEqual(box[7].children.map((o) => o.value), ['g/dL']);
  assert.doesNotMatch(box[8].textContent, /more than one unit/);
});

test('N14: a unit typed that the code does not use gets a note; free text is still accepted', async () => {
  const p = page(() => ({ ok: false, status: 500, json: async () => ({}) }), undefined, () => [LAB('1', [{ unit: 'mmol/L', n: 40 }])]);
  await p.open();
  p.set('tc-steps', 0, 1, key('1'));
  p.set('tc-steps', 0, 4, 'mg/dL');
  assert.match(stepBox(p, 0)[8].textContent, /"mg\/dL" is not used for this code.*nothing will match/);
  p.set('tc-steps', 0, 4, 'mmol/L');
  assert.doesNotMatch(stepBox(p, 0)[8].textContent, /not used for this code/);
});

test('N14: no units known (older stored summary, code without numbers, or labs unavailable) means no suggestions and no note', async () => {
  for (const labs of [() => [LAB('1')], () => [LAB('1', [])], undefined]) {
    const p = page(() => ({ ok: false, status: 500, json: async () => ({}) }), undefined, labs);
    await p.open();
    p.set('tc-steps', 0, 1, key('1'));
    p.set('tc-steps', 0, 4, 'mmol/L');
    assert.deepStrictEqual([stepBox(p, 0)[7].children.length, stepBox(p, 0)[8].textContent], [0, '']);
    assert.ok(p.$('tc-steps').children.length === 2, 'the code list still works');
  }
});

// Row PJ12c: the examples run as a job with progress and Cancel.
async function exRunning(exJob) {
  let first = true;
  const p = page(() => { const run = first; first = false; return { ok: true, status: 200, json: async () => (run ? answer : found) }; }, null, null, exJob);
  await p.open();
  p.set('tc-steps', 0, 1, key('1')); p.set('tc-steps', 1, 1, key('2'));
  p.$('tc-run').on.click();
  for (let i = 0; i < 4; i++) await tick();
  p.$('tc-show').on.click();
  for (let i = 0; i < 4; i++) await tick();
  return p;
}

test('PJ12c: the examples button starts a job, shows progress with Cancel, and keeps the button off while it runs', async () => {
  const p = await exRunning(running(3));
  assert.strictEqual(p.sent[1].url, '/api/cascade/examples/start');
  assert.strictEqual(p.$('tc-show').disabled, true);
  assert.match(p.$('tc-ex-progress').textContent, /load: 3 of 17/);
  assert.match(p.$('tc-ex-progress').textContent, /Cancel/);
  assert.strictEqual(p.$('tc-examples').children.length, 0);
});

test('PJ12c: changing a field while the examples run cancels that job and drops its answer', async () => {
  const p = await exRunning(running(3));
  p.set('tc-steps', 1, 1, key('3'));
  assert.ok(p.jobCalls.some((c) => c.method === 'POST' && /\/api\/jobs\/j2\/cancel$/.test(c.url)), 'the examples job is cancelled');
  assert.strictEqual(p.$('tc-show').disabled, false);
  assert.strictEqual(p.$('tc-examples').children.length, 0);
});

test('PJ12c: a cancelled or failed examples job ends in plain words and shows no examples', async () => {
  for (const [exJob, re] of [[ended('cancelled'), /Cancelled/], [ended('failed', { error: 'X' }), /examples failed \(X\)/]]) {
    const p = await exRunning(exJob);
    assert.match(p.$('tc-ex-status').textContent, re);
    assert.strictEqual(p.$('tc-show').disabled, false);
    assert.strictEqual(p.$('tc-examples').children.length, 0);
  }
});

// Row PJ12e: Save as Draft runs as a job and shows the saved id.
const savedOk = { success: true, batch: 'demo', label: 'pre-specified', answer_state: { state: 'found' }, saved: { id: 'PAT-000001', version: 1, new_version: true, evidence_id: '7' } };
async function saving(saveJob, title, saveReply) {
  let n = 0;
  const p = page(() => { const first = n++ === 0; return first ? { ok: true, status: 200, json: async () => answer } : (saveReply || { ok: true, status: 200, json: async () => savedOk }); }, null, null, null, saveJob);
  await p.open();
  p.set('tc-steps', 0, 1, key('1')); p.set('tc-steps', 1, 1, key('2'));
  p.$('tc-run').on.click();
  for (let i = 0; i < 4; i++) await tick();
  if (title !== undefined) p.$('tc-title').value = title;
  p.$('tc-save').on.click();
  for (let i = 0; i < 4; i++) await tick();
  return p;
}

test('PJ12e: the result panel has a title box and a Save as Draft button', () => {
  for (const id of ['tc-title', 'tc-save', 'tc-save-status', 'tc-save-progress']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(!/fetch\('\/api\/cascade\/save'/.test(script), 'the sync save route is gone');
});

test('PJ12e: Save as Draft starts the job with the batch and hypothesis only, then shows the saved id', async () => {
  const p = await saving(undefined, '');
  assert.strictEqual(p.sent[1].url, '/api/cascade/save/start');
  assert.deepStrictEqual(Object.keys(p.sent[1].body).sort(), ['batch', 'hypothesis'], 'no title when the box is empty, never any statistics');
  assert.deepStrictEqual(p.sent[1].body.hypothesis, p.sent[0].body.hypothesis);
  assert.match(p.$('tc-save-status').textContent, /Saved as PAT-000001, version 1\./);
  assert.strictEqual(p.$('tc-save').disabled, true, 'a second save would make a second pattern');
  p.set('tc-steps', 1, 1, key('3'));
  assert.strictEqual(p.$('tc-save').disabled, false); assert.strictEqual(p.$('tc-save-status').textContent, '');
});

test('PJ12e: a typed title is sent trimmed', async () => {
  const p = await saving(undefined, '  DM2 then CKD  ');
  assert.strictEqual(p.sent[1].body.title, 'DM2 then CKD');
});

test('PJ12e: while the save runs the button is off and progress with Cancel shows; changing a field cancels the job', async () => {
  const p = await saving(running(5));
  assert.strictEqual(p.$('tc-save').disabled, true);
  assert.match(p.$('tc-save-progress').textContent, /load: 5 of 17/);
  assert.match(p.$('tc-save-progress').textContent, /Cancel/);
  assert.strictEqual(p.$('tc-save-status').textContent.includes('Saved as'), false);
  p.set('tc-steps', 1, 1, key('3'));
  assert.ok(p.jobCalls.some((c) => c.method === 'POST' && /\/api\/jobs\/j3\/cancel$/.test(c.url)), 'the save job is cancelled');
  assert.strictEqual(p.$('tc-save').disabled, false);
});

test('PJ12e: a refused start, a failed or cancelled job end in plain words, say nothing was saved, and allow another try', async () => {
  let p = await saving(undefined, '', { ok: false, status: 403, json: async () => ({ success: false, code: 'NO_USER' }) });
  assert.match(p.$('tc-save-status').textContent, /may not save patterns/); assert.strictEqual(p.$('tc-save').disabled, false);
  p = await saving(ended('failed', { error: 'NO_PATTERN' }));
  assert.match(p.$('tc-save-status').textContent, /That pattern does not exist\. Nothing was saved/); assert.strictEqual(p.$('tc-save').disabled, false);
  p = await saving(ended('failed', { error: 'CASCADE_FAILED' }));
  assert.match(p.$('tc-save-status').textContent, /The save failed \(CASCADE_FAILED\)\. Nothing was saved/);
  p = await saving(ended('cancelled'));
  assert.match(p.$('tc-save-status').textContent, /Cancelled\. Nothing was saved/);
  p = await saving(ended('lost'));
  assert.match(p.$('tc-save-status').textContent, /Check the registry before saving again/); assert.strictEqual(p.$('tc-save').disabled, false);
});

// Example runs: made from the batch by the server; Run this example fills the form and starts the run.
const exOf = (id, h) => ({ id, title: `Example ${id}`, why: `Why ${id}.`, hypothesis: h });
const codesOf = (p, list) => p.$(list).children.map((r) => r.children[1].children[0].value);

test('example runs: the panel has a status line and a list; each example is drawn with its title, reason and a Run button', async () => {
  for (const id of ['tc-exr', 'tc-exr-status']) assert.ok(panel.includes(`id="${id}"`), id);
  exampleRuns = [exOf('a', { steps: [{ system: S, code: '1' }, { system: S, code: '2' }], window: 'd30' })];
  const p = page(); await p.open();
  assert.ok(p.urls.includes('/api/elements/cascade-examples?batch=demo'));
  const box = p.$('tc-exr').children[0];
  assert.deepStrictEqual([box.children[0].textContent, box.children[2].textContent], ['Example a', 'Run this example']);
  assert.match(box.children[1].textContent, /Why a\./);
  exampleRuns = [];
});

test('example runs: Run this example fills cohort, steps, window and gap, then posts exactly that hypothesis', async () => {
  const h = { scope: { require: [{ system: S, code: '3' }] }, steps: [{ system: S, code: '1' }, { system: S, code: '2' }], window: 'd90', max_gap_days: 30 };
  exampleRuns = [exOf('c', h)];
  const p = page(ok); await p.open();
  p.$('tc-exr').children[0].children[2].on.click();
  for (let i = 0; i < 6; i++) await tick();
  assert.deepStrictEqual([codesOf(p, 'tc-cohort'), codesOf(p, 'tc-steps')], [[key('3')], [key('1'), key('2')]]);
  assert.deepStrictEqual([p.$('tc-window').value, p.$('tc-gap').value], ['d90', '30']);
  assert.strictEqual(p.sent[0].url, '/api/cascade/test/start');
  assert.deepStrictEqual(plain(p.sent[0].body.hypothesis).steps, h.steps.map((e) => ({ system: e.system, code: e.code })));
  assert.deepStrictEqual(plain(p.sent[0].body.hypothesis).scope.require, [{ system: S, code: '3' }]);
  assert.strictEqual(p.sent[0].body.hypothesis.window, 'd90');
  exampleRuns = [];
});

test('example runs: a batch with no example says so, and a code that is not in the list is not run', async () => {
  exampleRuns = [];
  const p = page(ok); await p.open();
  assert.match(p.$('tc-exr-status').textContent, /No example fits this batch/);
  exampleRuns = [exOf('x', { steps: [{ system: S, code: '1' }, { system: S, code: 'nope' }], window: 'd30' })];
  const q = page(ok); await q.open();
  q.$('tc-exr').children[0].children[2].on.click();
  for (let i = 0; i < 4; i++) await tick();
  assert.strictEqual(q.sent.length, 0);
  assert.match(q.$('tc-run-status').textContent, /could not be filled in/);
  exampleRuns = [];
});

// Send to Test Your Cascade (from the Elements tab): window.CascadeSteps.set(batch, codes) fills the step rows once the batch's code list is loaded.
test('codes sent from the Elements tab become the steps, in that order, and nothing runs by itself', async () => {
  const p = page();
  p.win.CascadeSteps.set('demo', [{ system: S, code: '3' }, { system: S, code: '1' }, { system: S, code: '2' }]);
  await p.open();
  const rowsOf = () => p.$('tc-steps').children.map((r) => r.children[1].children[0].value);
  assert.deepStrictEqual(rowsOf(), [key('3'), key('1'), key('2')]);
  assert.match(p.$('tc-steps').children[0].textContent, /Step 1/);
  assert.match(p.$('tc-run-status').textContent, /Steps filled in from the Elements tab, in the order you selected them/);
  assert.strictEqual(p.sent.length, 0);                                    // no run until the person presses Run
  assert.strictEqual(p.$('tc-run').disabled, false);                       // the hypothesis is complete, so Run is ready
});
test('codes that are not in the batch code list are refused in words and leave the steps as they were', async () => {
  const p = page();
  p.win.CascadeSteps.set('demo', [{ system: S, code: '1' }, { system: S, code: 'nope' }]);
  await p.open();
  assert.match(p.$('tc-run-status').textContent, /could not be put in as steps: some codes are not in the code list/);
  assert.strictEqual(p.$('tc-steps').children.length, 2);
  assert.deepStrictEqual(p.$('tc-steps').children.map((r) => r.children[1].children[0].value), ['', '']);
});

// Show all patients (owner ask): the same job with all: true; each group says how many of how many it shows.
test('Show all patients asks for all: true and says "showing n of N" for each group; the short button does not send all', async () => {
  const all = { success: true, all: true, cap: 500, totals: { supporting: 7, contradicting: 1, incomplete: 0 }, groups: found.groups };
  const p = await shown(200, all, 'tc-show-all');
  assert.strictEqual(p.sent[1].url, '/api/cascade/examples/start');
  assert.deepStrictEqual(p.sent[1].body, { ...p.sent[0].body, all: true });
  const t = p.$('tc-examples').textContent.replace(/\s+/g, ' ');
  assert.match(t, /Supporting \(complete\) \(showing 1 of 7\)/); assert.match(t, /Contradicting \(partial\) \(showing 1 of 1\)/); assert.match(t, /Not followed up long enough \(showing 0 of 0\)/);
  assert.match(p.$('tc-ex-status').textContent, /All patients, up to 500 in each group\./);
  assert.strictEqual(p.$('tc-show').disabled, false); assert.strictEqual(p.$('tc-show-all').disabled, false);
  const q = await shown(200, found);
  assert.ok(!('all' in q.sent[1].body)); assert.ok(!/showing/.test(q.$('tc-examples').textContent));
});
test('Show all patients: a refusal says so and turns both buttons back on', async () => {
  const p = await shown(403, { success: false, error: 'no' }, 'tc-show-all');
  assert.match(p.$('tc-ex-status').textContent, /Only an administrator/);
  assert.strictEqual(p.$('tc-show').disabled, false); assert.strictEqual(p.$('tc-show-all').disabled, false);
  assert.ok(panel.includes('id="tc-show-all"'));
});

// Try other examples (owner ask): the server picks another pair at random, not the one just shown.
test('Try other examples: off until examples are drawn; a press asks for random=1 and skips the pair just shown', async () => {
  exampleRuns = [exOf('a', { steps: [{ system: S, code: '1' }, { system: S, code: '2' }], window: 'd30' })]; examplePair = 'S|1>S|2';
  const p = page(); assert.ok(panel.includes('id="tc-exr-again"'));
  await p.open();
  assert.strictEqual(p.$('tc-exr-again').disabled, false);
  exampleRuns = [exOf('b', { steps: [{ system: S, code: '2' }, { system: S, code: '3' }], window: 'd30' })]; examplePair = 'S|2>S|3';
  p.$('tc-exr-again').on.click(); for (let i = 0; i < 4; i++) await tick();
  assert.ok(p.urls.includes('/api/elements/cascade-examples?batch=demo&random=1&skip=' + encodeURIComponent('S|1>S|2')));
  assert.strictEqual(p.$('tc-exr').children[0].children[0].textContent, 'Example b');
  p.$('tc-exr-again').on.click(); for (let i = 0; i < 4; i++) await tick();
  assert.ok(p.urls.includes('/api/elements/cascade-examples?batch=demo&random=1&skip=' + encodeURIComponent('S|2>S|3')));   // the next press skips the new one
  exampleRuns = []; examplePair = '';
  p.$('tc-exr-again').on.click(); for (let i = 0; i < 4; i++) await tick();
  assert.strictEqual(p.$('tc-exr-again').disabled, true);
});
