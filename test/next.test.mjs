import './_env.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import { childProgress, computeNext, progressFor } from '../lib/next.js';
import { ensureState, findNode, gotoNode, resetState } from '../lib/state.js';

function book() {
  return {
    id: 'root',
    name: 'Root',
    root: {
      id: 'r',
      title: 'Root',
      text: '',
      children: [
        { id: 'r1', title: 'Done step', text: '', done: true },
        {
          id: 'r2',
          title: 'Open step',
          text: '',
          children: [
            { id: 'r2a', title: 'Done child', text: '', done: true },
            { id: 'r2b', title: 'Open child', text: '' },
          ],
        },
      ],
    },
  };
}

function load(session) {
  resetState(session);
  const state = ensureState(session, book);
  findNode(state.tree.root, 'r1').done = true;
  findNode(state.tree.root, 'r2a').done = true;
  return state;
}

test('childProgress counts done children', () => {
  const state = load('next-progress');
  assert.deepEqual(childProgress(state.tree.root), { done: 1, total: 2 });
});

test('root cursor suggests the first undone leaf', () => {
  const state = load('next-root');
  const next = computeNext(state);
  assert.equal(next.action, 'complete');
  assert.equal(next.node, 'r2b');
  assert.deepEqual(progressFor(state).current, { done: 1, total: 2 });
});

test('a done node suggests goto the next undone leaf', () => {
  const state = load('next-done');
  gotoNode(state, 'r1');
  const next = computeNext(state);
  assert.equal(next.action, 'goto');
  assert.equal(next.node, 'r2b');
});

test('a leaf under a partly done parent suggests completing the leaf', () => {
  const state = load('next-leaf');
  gotoNode(state, 'r2b');
  const next = computeNext(state);
  assert.equal(next.action, 'complete');
  assert.equal(next.node, 'r2b');
  assert.deepEqual(progressFor(state).parent, { done: 1, total: 2 });
});

test('no cursor suggests activating one', () => {
  const state = load('next-none');
  state.cursors = [];
  state.active = null;
  const next = computeNext(state);
  assert.equal(next.action, 'activate');
});
