import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadConfig } from '../lib/config.js';

test('defaults are safe with no environment', () => {
  const cfg = loadConfig({});
  assert.match(cfg.bookDir, /\.dsh\/tree-book$/);
  assert.equal(cfg.viewBudget, 4200);
  assert.equal(cfg.agentLang, 'en');
  assert.equal(cfg.userLang, 'zh');
  assert.equal(cfg.hooksEnabled, true);
  assert.equal(cfg.storage, 'sqlite');
});

test('environment overrides are read', () => {
  const cfg = loadConfig({
    DSH_TREE_BOOK: '/tmp/book',
    DSH_TREE_VIEW_BUDGET: '9000',
    DSH_TREE_STORE: 'json',
    DSH_TREE_AGENT_LANG: 'zh',
  });
  assert.equal(cfg.bookDir, '/tmp/book');
  assert.equal(cfg.viewBudget, 9000);
  assert.equal(cfg.storage, 'json');
  assert.equal(cfg.agentLang, 'zh');
});

test('invalid budget falls back to default', () => {
  assert.equal(loadConfig({ DSH_TREE_VIEW_BUDGET: 'abc' }).viewBudget, 4200);
  assert.equal(loadConfig({ DSH_TREE_VIEW_BUDGET: '100' }).viewBudget, 4200);
});
