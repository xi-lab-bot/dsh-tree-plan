import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeLang, resolveText, resolveTitle } from '../lib/i18n.js';
import { renderView } from '../lib/view.js';

const node = {
  id: 'r',
  title: 'Session',
  title_zh: '会话',
  text: 'English guidance.',
  text_zh: '中文指引。',
};

const state = {
  session: 't',
  tree: { id: 'root', name: 'Session root', name_zh: '会话根', root: node },
  cursors: [{ id: 'c1', node: 'r', expanded: ['r'], status: 'active' }],
  active: 'c1',
  rev: 1,
  history: [],
};

test('resolveTitle prefers the requested language and falls back', () => {
  assert.equal(resolveTitle(node, 'zh'), '会话');
  assert.equal(resolveTitle(node, 'en'), 'Session');
  assert.equal(resolveTitle({ title: 'Only English' }, 'zh'), 'Only English');
  assert.equal(resolveTitle(null, 'zh'), '');
});

test('resolveText falls back to the canonical text', () => {
  assert.equal(resolveText(node, 'zh'), '中文指引。');
  assert.equal(resolveText(node, 'en'), 'English guidance.');
  assert.equal(resolveText({ text: 'x' }, 'zh'), 'x');
});

test('normalizeLang accepts known languages only', () => {
  assert.equal(normalizeLang('zh'), 'zh');
  assert.equal(normalizeLang('en'), 'en');
  assert.equal(normalizeLang('fr', 'en'), 'en');
  assert.equal(normalizeLang(undefined, 'zh'), 'zh');
});

test('renderView renders the user language', () => {
  const zh = renderView(state, { lang: 'zh' });
  assert.match(zh, /\[r\] 会话/);
  assert.match(zh, /←c1\(current\)/);
  assert.match(zh, /中文指引。/);

  const en = renderView(state, { lang: 'en' });
  assert.match(en, /\[r\] Session/);
  assert.match(en, /←c1\(current\)/);
  assert.match(en, /English guidance\./);
});
