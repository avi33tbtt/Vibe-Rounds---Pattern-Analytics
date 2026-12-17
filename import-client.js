// VibeRounds Pattern Analytics: browser-side import helpers (row B2b). Pure functions, no DOM, no network.
// Reads FHIR files, parses JSON / NDJSON, checks them locally and splits them into request-sized chunks.
// Self-test: node import-client.js --selftest
'use strict';
(function (root) {
  var DEFAULT_MAX_BYTES = 16 * 1024 * 1024;   // server default for IMPORT_MAX_BYTES
  var MARGIN = 0.9;                            // stay under the limit
  var bytes = function (s) { return typeof Buffer !== 'undefined' ? Buffer.byteLength(s, 'utf8') : new TextEncoder().encode(s).length; };

  // Same shape rule as import-routes.js resourcesOf: Bundle, array, or single resource.
  function resourcesOf(value) {
    var list = Array.isArray(value) ? value : value && value.resourceType === 'Bundle' ? value.entry : value && value.resourceType ? [value] : null;
    return Array.isArray(list) ? list.map(function (e) { return (e && e.resource) || e; }).filter(function (r) { return r && r.resourceType; }) : null;
  }

  // One file's text -> { resources, error }. Errors never quote record content.
  function parseText(name, text) {
    var s = String(text).replace(/^\uFEFF/, '');
    var whole;
    try { whole = JSON.parse(s); } catch (e) { whole = undefined; }
    if (whole !== undefined) {
      var r = resourcesOf(whole);
      return r && r.length ? { resources: r, error: null } : { resources: [], error: name + ': no FHIR resources found.' };
    }
    var lines = s.split(/\r?\n/).filter(function (l) { return l.trim(); });
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var v;
      try { v = JSON.parse(lines[i]); } catch (e) { return { resources: [], error: name + ': line ' + (i + 1) + ' is not valid JSON.' }; }
      var rs = resourcesOf(v);
      if (!rs) return { resources: [], error: name + ': line ' + (i + 1) + ' is not a FHIR resource.' };
      out = out.concat(rs);
    }
    return out.length ? { resources: out, error: null } : { resources: [], error: name + ': the file is empty or has no FHIR resources.' };
  }

  // files: [{ name, text }] -> { resources, byType, files:[{name,count,error}] }
  function check(files) {
    var resources = [], byType = {}, report = [];
    files.forEach(function (f) {
      var p = parseText(f.name, f.text);
      p.resources.forEach(function (r) { byType[r.resourceType] = (byType[r.resourceType] || 0) + 1; resources.push(r); });
      report.push({ name: f.name, count: p.resources.length, error: p.error });
    });
    return { resources: resources, byType: byType, files: report };
  }

  // Split resources into chunks whose request body (batchId + attested + array) stays under maxBytes.
  // A single resource larger than the limit becomes its own chunk with tooLarge: true (the caller reports it).
  function chunk(resources, batchId, maxBytes) {
    var limit = Math.floor((maxBytes || DEFAULT_MAX_BYTES) * MARGIN);
    var overhead = bytes(JSON.stringify({ batchId: batchId, attested: true, bundle: [] }));
    var chunks = [], cur = [], size = overhead;
    resources.forEach(function (r) {
      var n = bytes(JSON.stringify(r)) + 1;   // +1 for the comma
      if (overhead + n > limit) {
        if (cur.length) { chunks.push({ resources: cur, tooLarge: false }); cur = []; size = overhead; }
        chunks.push({ resources: [r], tooLarge: true });
        return;
      }
      if (size + n > limit) { chunks.push({ resources: cur, tooLarge: false }); cur = []; size = overhead; }
      cur.push(r); size += n;
    });
    if (cur.length) chunks.push({ resources: cur, tooLarge: false });
    return chunks;
  }

  // Browser File objects -> [{ name, text }] (uses File.text(); no DOM).
  function readFiles(files) {
    return Promise.all(Array.prototype.map.call(files, function (f) {
      return f.text().then(function (text) { return { name: f.webkitRelativePath || f.name, text: text }; });
    }));
  }

  var api = { DEFAULT_MAX_BYTES: DEFAULT_MAX_BYTES, resourcesOf: resourcesOf, parseText: parseText, check: check, chunk: chunk, readFiles: readFiles };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ImportClient = api;

  function selftest() {
    var assert = require('assert');
    var p = { resourceType: 'Patient', id: 'p1' }, c = { resourceType: 'Condition', id: 'c1' };
    assert.deepStrictEqual(parseText('a', JSON.stringify({ resourceType: 'Bundle', entry: [{ resource: p }, { resource: c }] })).resources, [p, c]);
    assert.deepStrictEqual(parseText('a', JSON.stringify([p, c])).resources, [p, c]);
    assert.deepStrictEqual(parseText('a', JSON.stringify(p)).resources, [p]);
    assert.deepStrictEqual(parseText('a', JSON.stringify(p) + '\n\n' + JSON.stringify(c) + '\n').resources, [p, c]);
    assert.deepStrictEqual(parseText('a', '\uFEFF' + JSON.stringify(p)).resources, [p]);
    var bad = parseText('x.ndjson', JSON.stringify(p) + '\n{"secret": oops');
    assert.strictEqual(bad.error, 'x.ndjson: line 2 is not valid JSON.');
    assert.ok(!/secret/.test(bad.error));
    assert.ok(parseText('e', '').error && parseText('e', '{"a":1}').error);
    var k = check([{ name: 'a', text: JSON.stringify([p, c, c]) }, { name: 'b', text: 'nope' }]);
    assert.deepStrictEqual(k.byType, { Patient: 1, Condition: 2 });
    assert.strictEqual(k.files[1].count, 0); assert.ok(k.files[1].error);
    var rs = []; for (var i = 0; i < 50; i++) rs.push({ resourceType: 'Observation', id: 'o' + i, note: 'x'.repeat(100) });
    var ch = chunk(rs, 'b1', 2000 / MARGIN);   // limit 2000 bytes
    assert.ok(ch.length > 1);
    assert.deepStrictEqual([].concat.apply([], ch.map(function (x) { return x.resources; })), rs);
    ch.forEach(function (x) { assert.ok(bytes(JSON.stringify({ batchId: 'b1', attested: true, bundle: x.resources })) <= 2000); assert.ok(!x.tooLarge); });
    var big = chunk([p, { resourceType: 'Observation', note: 'y'.repeat(5000) }, c], 'b1', 2000 / MARGIN);
    assert.deepStrictEqual(big.map(function (x) { return [x.resources.length, x.tooLarge]; }), [[1, false], [1, true], [1, false]]);
    assert.deepStrictEqual(chunk([], 'b1'), []);
    console.log('import-client.js selftest: ok');
  }
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module && process.argv.includes('--selftest')) selftest();
})(typeof window !== 'undefined' ? window : globalThis);
