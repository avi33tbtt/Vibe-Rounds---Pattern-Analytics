// Row A3g tests: sign-in page wording and redirect targets. Run: node --test test/login-page.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'login.html'), 'utf8');

test('the page names this app and states the data-use rule (PD-17)', () => {
  assert.ok(html.includes('<title>Sign in · VibeRounds Pattern Analytics</title>'));
  assert.ok(html.includes('<h1>VibeRounds Pattern Analytics</h1>'));
  assert.match(html, /de-identified, ethically approved and legally permitted data only\. Not for clinical use\./);
});

test('no link to a page this app does not have, and sign-in only ever goes to /', () => {
  assert.ok(!html.includes('/about'));
  assert.deepStrictEqual([...html.matchAll(/href="(\/[^"]*)"/g)], []);
  const targets = [...html.matchAll(/location\.(?:replace|assign)\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(targets.length && targets.every((t) => t === "'/'"), targets.join());
  assert.ok(!/URLSearchParams|location\.(search|hash|href)/.test(html), 'no redirect target is read from the address');
});
