// Row R2a tests: graphOf, the model of the cascade graph (layers, nodes, edges, strength). The block is cut out of the page script and run on its own: no page, no drawing.
// Run: node --test test/discover-graph.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const block = html.slice(html.indexOf('/* BEGIN:cascade-graph */'), html.indexOf('/* END:cascade-graph */'));
const ctx = {}; vm.runInNewContext(block + ';this.graphOf = graphOf;', ctx);
const graphOf = (t) => JSON.parse(JSON.stringify(ctx.graphOf(t)));
const node = (id, parent, pattern, patients) => ({ id, parent, pattern, length: pattern.length, patients, children: [], branching: false });
const P = (...k) => k.map((c) => `S|${c}`);
// 100 patients start with A; 60 go on to B and 20 to C; 30 of the 60 go on to D after B
const TREE = { nodes: [node(1, null, P('A'), 100), node(2, 1, P('A', 'B'), 60), node(3, 1, P('A', 'C'), 20), node(4, 2, P('A', 'B', 'D'), 30), node(5, null, P('E'), 40)], roots: [1, 5], cascades: [2, 3, 4] };

test('layers are the number of steps; order inside a layer follows the parent, then more patients, then id', () => {
  const g = graphOf(TREE);
  assert.deepStrictEqual(g.layers, [[1, 5], [2, 3], [4]]);
  assert.deepStrictEqual(g.nodes.map((n) => [n.id, n.layer, n.row]), [[1, 0, 0], [5, 0, 1], [2, 1, 0], [3, 1, 1], [4, 2, 0]]);
  assert.strictEqual(g.max_patients, 100);
  const flip = { nodes: [TREE.nodes[0], node(3, 1, P('A', 'C'), 20), node(2, 1, P('A', 'B'), 60), TREE.nodes[4]] };   // the input order does not decide
  assert.deepStrictEqual(graphOf(flip).layers, [[1, 5], [2, 3]]);
  const tie = { nodes: [node('b', null, P('B'), 10), node('a', null, P('A'), 10)] };
  assert.deepStrictEqual(graphOf(tie).layers, [['a', 'b']]);
});

test('an edge goes from parent to child with strength = child patients over parent patients (by hand: 60/100, 20/100, 30/60)', () => {
  const g = graphOf(TREE);
  assert.deepStrictEqual(g.edges.map((e) => [e.from, e.to, e.strength]), [[1, 2, 0.6], [1, 3, 0.2], [2, 4, 0.5]]);
  assert.strictEqual(g.edges.some((e) => e.to === 5), false);   // a root has no edge
});

test('a hidden number ("<5", null, or not a number) is never turned into a size or a strength', () => {
  const t = { nodes: [node(1, null, P('A'), 100), node(2, 1, P('A', 'B'), '<5'), node(3, 1, P('A', 'C'), null), node(4, 2, P('A', 'B', 'D'), 8)] };
  const g = graphOf(t);
  assert.deepStrictEqual(g.nodes.map((n) => [n.id, n.patients, n.hidden]), [[1, 100, false], [2, null, true], [3, null, true], [4, 8, false]]);
  assert.deepStrictEqual(g.edges.map((e) => [e.from, e.to, e.strength]), [[1, 2, null], [1, 3, null], [2, 4, null]]);
  assert.strictEqual(g.max_patients, 100);
  assert.strictEqual(graphOf({ nodes: [node(1, null, P('A'), '<5')] }).max_patients, 0);
  assert.strictEqual(graphOf({ nodes: [node(1, null, P('A'), 0), node(2, 1, P('A', 'B'), 0)] }).edges[0].strength, null);   // a parent of 0 gives no share
});

test('bad input gives an empty graph; a node with a missing parent or a repeated id is not drawn as an edge; the input is not changed', () => {
  const empty = { layers: [], nodes: [], edges: [], max_patients: 0 };
  for (const x of [null, undefined, {}, { nodes: 'x' }, { nodes: [null, { id: 1 }, { id: 2, length: 0 }] }]) assert.deepStrictEqual(graphOf(x), empty);
  const t = { nodes: [node(1, null, P('A'), 10), node(1, null, P('Z'), 99), node(2, 77, P('A', 'B'), 5), node(3, 1, P('A', 'B', 'C'), 4)] };
  const before = JSON.stringify(t), g = graphOf(t);
  assert.deepStrictEqual(g.nodes.map((n) => n.id), [1, 2, 3]);   // the second node 1 is dropped
  assert.deepStrictEqual(g.edges, []);                            // 2 has no parent 77; 3 skips a layer (its parent is 1, two steps up)
  assert.strictEqual(JSON.stringify(t), before);
});

test('the block holds no page code and no storage: it is only a function', () => {
  assert.ok(!/document|window|innerHTML|localStorage|fetch/.test(block));
});
