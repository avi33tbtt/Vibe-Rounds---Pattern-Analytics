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

// A very small stand-in for the DOM: only what the tab's script uses.
class Node {
  constructor() { this.children = []; this.on = {}; this.value = ''; this.text = ''; this.hidden = false; this.disabled = false; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }
  addEventListener(type, fn) { this.on[type] = fn; }
}
const tick = () => new Promise((r) => setImmediate(r));
function page(reply) {
  const ids = {}, sent = [];
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node()), createElement: () => new Node() };
  const fetch = async (url, opts) => {
    if (url === '/api/elements/batches') return { ok: true, json: async () => ({ batches: ['demo'] }) };
    if (url.startsWith('/api/elements?')) return { ok: true, json: async () => ({ elements: ['1', '2', '3'].map((code) => ({ system: S, code, display: `c${code}` })) }) };
    sent.push({ url, body: JSON.parse(opts.body) });
    return reply();
  };
  vm.runInNewContext(script, { document, fetch });
  const $ = document.getElementById;
  // row n of a list: [title, code label, op label, value label, unit label, episodes label, remove]
  const set = (list, n, i, v) => { const c = $(list).children[n].children[i].children[0]; c.value = v; c.on.input(); };
  const open = async () => { $('tab-cascade').on.click(); for (let i = 0; i < 4; i++) await tick(); };
  return { $, sent, set, open };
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
