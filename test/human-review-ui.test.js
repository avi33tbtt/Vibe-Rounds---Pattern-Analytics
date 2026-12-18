// Row F3a tests: the human review form shell on the Review tab. Run: node --test test/human-review-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));

test('the Review panel has the form fields, the three decisions, the limitations tick, a result line and an error line', () => {
  assert.ok(panel.includes('id="panel-review"') && panel.includes('aria-labelledby="tab-review"'));
  for (const id of ['rv-form', 'rv-pattern', 'rv-version', 'rv-evidence', 'rv-decision', 'rv-ack', 'rv-note', 'rv-submit', 'rv-result', 'rv-error']) assert.ok(panel.includes(`id="${id}"`), id);
  for (const v of ['verified', 'rejected', 'needs_investigation']) assert.ok(panel.includes(`<option value="${v}">`), v);
  assert.match(panel, /id="rv-ack"/);
  assert.match(panel, /<input type="checkbox" id="rv-ack">/);
  assert.match(panel, /id="rv-result" role="status"/);
  assert.match(panel, /id="rv-error" role="alert"/);
  for (const id of ['rv-pattern', 'rv-version', 'rv-evidence', 'rv-decision', 'rv-note']) assert.match(panel, new RegExp(`<label for="${id}">`), `label for ${id}`);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html), 'values are written with textContent only');
  assert.ok(!/localStorage|sessionStorage/.test(panel), 'no browser storage for review data');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);   // every block parses
});

// A small fake page: enough of the DOM for the review script. Text is only ever set through textContent.
function page() {
  const els = {};
  class El {
    constructor() { this.on = {}; this._text = ''; this.value = ''; this.checked = false; this.disabled = false; }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); }
    addEventListener(n, f) { this.on[n] = f; }
  }
  return { els, document: { getElementById: (id) => (els[id] = els[id] || new El()) } };
}
function script() {
  const a = html.indexOf('(function () {\n  // Row F3a'), b = html.indexOf('(function () {\n  var tabs = ');
  assert.ok(a > 0 && b > a, 'review script markers');
  return html.slice(a, b);
}
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise((r) => setTimeout(r, 5));

function run(answer) {
  const { els, document } = page(), calls = [];
  const fetch = async (u, init) => { calls.push({ u, init }); if (answer instanceof Function) return answer(); return answer; };
  for (const id of ['rv-form', 'rv-pattern', 'rv-version', 'rv-evidence', 'rv-decision', 'rv-ack', 'rv-note', 'rv-submit', 'rv-result', 'rv-error']) document.getElementById(id);   // the page has them all from the start
  new Function('document', 'fetch', script())(document, fetch);
  return { els, calls };
}
function fill(els, o = {}) {
  const v = { pattern: 'PAT-000001', version: '2', evidence: '9', decision: 'verified', ack: true, note: '', ...o };
  els['rv-pattern'].value = v.pattern; els['rv-version'].value = v.version; els['rv-evidence'].value = v.evidence;
  els['rv-decision'].value = v.decision; els['rv-ack'].checked = v.ack; els['rv-note'].value = v.note;
}
const fire = (t) => t.els['rv-form'].on.submit({ preventDefault() { t.prevented = true; } });
const submit = async (t) => { fire(t); await tick(); };
const SAVED = { success: true, review: { id: '5', pattern_id: 'PAT-000001', version: 2, evidence_id: '9', decision: 'verified', reviewer: 'sita@example.org', created_at: '2026-12-18T10:00:00.000Z' } };

test('a good form posts the decision to the pattern address and shows the saved review', async () => {
  const t = run(reply(201, SAVED));
  fill(t.els, { pattern: 'PAT/1 x', note: '  looks real  ' });
  await submit(t);
  assert.strictEqual(t.prevented, true);
  assert.strictEqual(t.calls.length, 1);
  assert.strictEqual(t.calls[0].u, '/api/patterns/PAT%2F1%20x/human-review');   // the id is encoded, never put in as it was typed
  assert.deepStrictEqual([t.calls[0].init.method, t.calls[0].init.credentials, t.calls[0].init.headers['Content-Type']], ['POST', 'same-origin', 'application/json']);
  assert.deepStrictEqual(JSON.parse(t.calls[0].init.body), { version: 2, evidence_id: '9', decision: 'verified', limitations_ack: true, note: 'looks real' });
  assert.strictEqual(t.els['rv-result'].textContent, 'Saved review 5: verified for PAT-000001 version 2, evidence run 9, by sita@example.org.');
  assert.strictEqual(t.els['rv-error'].textContent, '');
  assert.strictEqual(t.els['rv-submit'].disabled, false);
});

test('the body never names the reviewer; an empty note is left out; a rejection needs no tick', async () => {
  const t = run(reply(201, { success: true, review: { ...SAVED.review, decision: 'rejected' } }));
  fill(t.els, { decision: 'rejected', ack: false });
  await submit(t);
  const sent = JSON.parse(t.calls[0].init.body);
  assert.deepStrictEqual(sent, { version: 2, evidence_id: '9', decision: 'rejected', limitations_ack: false });
  assert.ok(!('reviewer' in sent) && !('pattern_id' in sent) && !('note' in sent));
});

test('a form that is not complete sends nothing and says what is missing', async () => {
  const cases = [
    [{ pattern: ' ' }, /pattern id/], [{ version: '0' }, /version/], [{ version: '1.5' }, /version/], [{ version: '' }, /version/],
    [{ evidence: 'a1' }, /evidence run id/], [{ evidence: '0' }, /evidence run id/], [{ decision: '' }, /Choose a decision/], [{ decision: 'approved' }, /Choose a decision/],
    [{ decision: 'verified', ack: false }, /limitations tick/]];
  for (const [o, re] of cases) {
    const t = run(reply(201, SAVED));
    fill(t.els, o);
    await submit(t);
    assert.strictEqual(t.calls.length, 0, JSON.stringify(o));
    assert.match(t.els['rv-error'].textContent, re, JSON.stringify(o));
    assert.strictEqual(t.els['rv-result'].textContent, '');
  }
});

test('a refusal shows the HTTP status, the code and the server text; a later success clears it', async () => {
  let n = 0;
  const t = run(() => (++n === 1 ? reply(403, { success: false, code: 'SECOND_REVIEWER', error: 'A second reviewer must verify this.' }) : reply(201, SAVED)));
  fill(t.els);
  await submit(t);
  assert.strictEqual(t.els['rv-error'].textContent, 'The review was not saved (HTTP 403, SECOND_REVIEWER): A second reviewer must verify this.');
  assert.strictEqual(t.els['rv-result'].textContent, '');
  await submit(t);
  assert.strictEqual(t.els['rv-error'].textContent, '');
  assert.match(t.els['rv-result'].textContent, /^Saved review 5/);
});

test('an answer that is not JSON, and a dead network, both end in a plain error line and a usable button', async () => {
  let t = run({ ok: false, status: 502, json: async () => { throw new Error('no json'); } });
  fill(t.els);
  await submit(t);
  assert.strictEqual(t.els['rv-error'].textContent, 'The review was not saved (HTTP 502).');
  assert.strictEqual(t.els['rv-submit'].disabled, false);
  t = run(() => { throw new TypeError('network down'); });
  fill(t.els);
  await submit(t);
  assert.strictEqual(t.els['rv-error'].textContent, 'The review was not saved: the server could not be reached.');
  assert.strictEqual(t.els['rv-submit'].disabled, false);
});

test('while a save is running the button is off and a second submit sends nothing', async () => {
  let release;
  const t = run(() => new Promise((r) => { release = () => r(reply(201, SAVED)); }));
  fill(t.els);
  fire(t);
  assert.strictEqual(t.els['rv-submit'].disabled, true);
  assert.strictEqual(t.els['rv-result'].textContent, 'Saving...');
  await submit(t);
  assert.strictEqual(t.calls.length, 1);
  release();
  await tick();
  assert.strictEqual(t.els['rv-submit'].disabled, false);
});

test('server text is shown as text, never as markup', async () => {
  const t = run(reply(409, { success: false, code: 'STALE', error: '<img src=x onerror=alert(1)>' }));
  fill(t.els);
  await submit(t);
  assert.strictEqual(t.els['rv-error'].textContent, 'The review was not saved (HTTP 409, STALE): <img src=x onerror=alert(1)>');
});
