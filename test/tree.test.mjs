import './_env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderFullTree } from '../lib/view.js';

const state = {
  tree: {
    id: 'root',
    name: 'Root',
    root: {
      id: 'r',
      title: 'Session root',
      text: '',
      children: [
        { id: 'r1', title: 'Understand the request', text: '', done: true },
        { id: 'r2', title: 'Explore the existing environment', text: '', done: false },
        {
          id: 'r3',
          title: 'Align with the user',
          text: 'Put the goal, acceptance and boundaries in front of the user.',
        },
      ],
    },
  },
  cursors: [
    { id: 'c1', node: 'r3', status: 'active' },
    { id: 'c2', node: 'r2', status: 'shelved' },
  ],
};

test('full tree: structure first, ids, done marks, cursor marks, leaf text', () => {
  const text = renderFullTree(state, { lang: 'en' });
  assert.match(text, /^\[r\] Session root$/m);
  assert.match(text, /├─ \[r1\] Understand the request ✓/);
  assert.match(text, /├─ \[r2\] Explore the existing environment ←c2/);
  assert.match(text, /└─ \[r3\] Align with the user ←c1\(current\)/);
  assert.match(text, /└─ Put the goal, acceptance and boundaries in front of the user\./);
});

test('full tree: Chinese titles resolve when present', () => {
  const zh = {
    tree: {
      id: 'root',
      name_zh: '根',
      root: { id: 'r', title: 'Session root', title_zh: '会话根', text: '', children: [] },
    },
    cursors: [],
  };
  assert.match(renderFullTree(zh, { lang: 'zh' }), /会话根/);
});


