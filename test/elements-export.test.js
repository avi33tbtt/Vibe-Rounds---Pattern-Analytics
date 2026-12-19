// Owner ask (outside the rows): Elements tab, download the whole case id list as CSV and copy it. Pure helpers and page wiring; no database.
// Run: node --test test/elements-export.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:elements -->'), html.indexOf('<!-- END:elements -->'));

function helpers() {
  const a = html.indexOf('/* BEGIN:case-export */'), b = html.indexOf('/* END:case-export */');
  assert.ok(a > 0 && b > a, 'case-export markers');
  const ctx = { Promise };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b), ctx);
  return ctx;
}

test('csvOf: header, one id per line, CRLF, byte order mark', () => {
  const { csvOf } = helpers();
  assert.strictEqual(csvOf(['a1', 'b2']), '\uFEFFcase_id\r\na1\r\nb2\r\n');
  assert.strictEqual(csvOf([]), '\uFEFFcase_id\r\n');
});

test('csvOf: quotes commas, quotes and line breaks; stops a spreadsheet formula', () => {
  const { csvOf } = helpers();
  const rows = csvOf(['a,b', 'say "hi"', 'x\ny', '=SUM(A1)', '@cmd', '+cmd', '-cmd', '-12', '+5', '3.5']).split('\r\n');
  assert.strictEqual(rows[1], '"a,b"');
  assert.strictEqual(rows[2], '"say ""hi"""');
  assert.strictEqual(rows[3], '"x\ny"');
  assert.ok(rows.includes("'=SUM(A1)") && rows.includes("'@cmd") && rows.includes("'+cmd") && rows.includes("'-cmd"));
  assert.ok(rows.includes('-12') && rows.includes('+5') && rows.includes('3.5'), 'plain numbers stay as they are');
});

test('fileNameOf keeps only safe characters', () => {
  const { fileNameOf } = helpers();
  assert.strictEqual(fileNameOf('demo_1'), 'case-ids-demo_1.csv');
  assert.strictEqual(fileNameOf('a b/../c'), 'case-ids-a_b_.._c.csv');
});

const pager = (total, page) => {
  const all = Array.from({ length: total }, (_, i) => 'c' + i), seen = [];
  return { seen, fetchPage: (offset) => { seen.push(offset); return Promise.resolve({ cases: all.slice(offset, offset + page), has_more: offset + page < total }); } };
};

test('collectAll reads page after page until the list ends', async () => {
  const { collectAll } = helpers();
  const p = pager(1200, 500);
  const r = await collectAll(p.fetchPage, 50000, () => false);
  assert.strictEqual(r.ids.length, 1200);
  assert.strictEqual(r.cut, false);
  assert.deepStrictEqual(p.seen, [0, 500, 1000]);
  assert.deepStrictEqual(Array.from(r.ids.slice(0, 2)), ['c0', 'c1']);
});

test('collectAll: an empty list, and a list of exactly the maximum, are not cut', async () => {
  const { collectAll } = helpers();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await collectAll(pager(0, 500).fetchPage, 1000, () => false))), { ids: [], cut: false });
  const r = await collectAll(pager(1000, 500).fetchPage, 1000, () => false);
  assert.strictEqual(r.ids.length, 1000);
  assert.strictEqual(r.cut, false);
});

test('collectAll stops at the maximum and says the list was cut', async () => {
  const { collectAll } = helpers();
  const p = pager(5000, 500);
  const r = await collectAll(p.fetchPage, 1000, () => false);
  assert.strictEqual(r.ids.length, 1000);
  assert.strictEqual(r.cut, true);
  assert.deepStrictEqual(p.seen, [0, 500], 'no page is read past the maximum');
});

test('collectAll drops the result when the list on screen changed meanwhile', async () => {
  const { collectAll } = helpers();
  const p = pager(1200, 500);
  let n = 0;
  const r = await collectAll(p.fetchPage, 50000, () => ++n >= 2);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { stale: true });
  assert.deepStrictEqual(p.seen, [0, 500], 'it stops reading once stale');
});

test('the Case ids section has the two buttons with names a screen reader can use, and a status line', () => {
  const sec = panel.slice(panel.indexOf('<section id="el-cases"'), panel.indexOf('</section>', panel.indexOf('<section id="el-cases"')));
  assert.match(sec, /<button type="button" id="el-cases-csv">Download case ids \(CSV\)<\/button>/);
  assert.match(sec, /<button type="button" id="el-cases-copy" aria-label="Copy the whole list of case ids">/);
  assert.match(sec, /<span id="el-cases-export-status" role="status"><\/span>/);
});

test('the export reads the same route as the list, 500 a page, and never writes HTML or browser storage', () => {
  assert.match(html, /casesUrl\(f\.batch, f, offset\) \+ '&limit=' \+ EXPORT_PAGE/);
  assert.match(html, /expCache/);
  const block = html.slice(html.indexOf('/* BEGIN:case-export */'), html.indexOf('document.getElementById(\'el-cases-close\')'));
  assert.ok(!/innerHTML|insertAdjacentHTML|localStorage|sessionStorage/.test(block));
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html));
});

test('opening or closing a list drops the saved full list, so a new filter never exports the old ids', () => {
  assert.match(html, /function closeCases\(\) \{ expReset\(\);/);
  assert.match(html, /expReset\(\); casesBox\.hidden = false;/);
});

test('every script block on the page parses', () => {
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});
