import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCockpit, renderFullTree, renderView } from '../lib/view.js';

function makeTree() {
  return {
    id: 'root',
    title: 'Root',
    text: 'root text',
    children: [
      {
        id: 'a',
        title: 'A',
        text: 'A text',
        children: [
          { id: 'a1', title: 'A1', text: 'A1 text', done: true },
          { id: 'a2', title: 'A2', text: 'A2 text' },
        ],
      },
      {
        id: 'b',
        title: 'B',
        text: 'B text',
        children: [
          { id: 'b1', title: 'B1', text: 'B1 text' },
          { id: 'b2', title: 'B2', text: 'B2 text' },
        ],
      },
    ],
  };
}

function makeState(cursorNode) {
  return {
    tree: { id: 'root', root: makeTree() },
    cursors: [{ id: 'c1', node: cursorNode, status: 'active', expanded: [] }],
    active: 'c1',
  };
}

test('window keeps past sibling titles but hides their text', () => {
  const view = renderView(makeState('a2'));
  assert.match(view, /\[a1\] A1 ✓/);
  assert.ok(!view.includes('A1 text'));
  assert.ok(view.includes('A2 text'));
  assert.match(view, /\[a2\] A2 ←c1\(current\)/);
  // ancestors and past ancestors keep titles only
  assert.ok(!view.includes('A text'));
  assert.ok(!view.includes('root text'));
});

test('window shows later siblings after the current leaf', () => {
  const view = renderView(makeState('a2'));
  assert.ok(view.includes('[b1] B1'));
  assert.ok(view.includes('B1 text'));
  assert.ok(view.includes('B2 text'));
});

test('leaf cursor yields later sibling text, past subtree titles only', () => {
  const view = renderView(makeState('b1'));
  assert.ok(!view.includes('A1 text'));
  assert.ok(!view.includes('A2 text'));
  assert.ok(view.includes('B1 text'));
  assert.ok(view.includes('B2 text'));
});

test('budget clips future text but never the current node', () => {
  const clipped = renderView(makeState('a2'), { budget: 2 });
  assert.ok(clipped.includes('A2 text'));
  assert.ok(!clipped.includes('B1 text'));
  assert.ok(!clipped.includes('B2 text'));

  const zero = renderView(makeState('a2'), { budget: 0 });
  assert.ok(zero.includes('A2 text'));
});

test('full tree keeps every text', () => {
  const full = renderFullTree(makeState('a2'));
  assert.ok(full.includes('A1 text'));
  assert.ok(full.includes('A2 text'));
  assert.ok(full.includes('B1 text'));
});

test('cockpit lists every cursor with titles only', () => {
  const state = makeState('a1');
  state.cursors.push({ id: 'c2', node: 'b2', status: 'shelved', expanded: [] });
  const out = renderCockpit(state, { lang: 'en' });
  assert.match(out, /Cockpit \(2 cursors; \* = active\)/);
  assert.match(out, /\* c1/);
  assert.match(out, / c2/);
  assert.ok(out.includes('[b2] B2'));
  assert.ok(!out.includes('B2 text'));
});

test('collect only records full, untruncated renders', () => {
  const state = makeState('a');
  const collect = [];
  renderView(state, { budget: 6, lang: 'en', collect });
  assert.ok(collect.includes('a'));
  assert.ok(!collect.includes('a1'));
  assert.ok(!collect.includes('a2'));
});
