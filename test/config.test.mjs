import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadConfig } from '../lib/config.js';

test('defaults are safe with no environment', () => {
  const cfg = loadConfig({});
  assert.match(cfg.bookDir, /\.dsh\/tree-book$/);
  assert.equal(cfg.viewBudget, 4200);
  assert.equal(cfg.allowCompleteUnexpanded, false);
});

test('environment overrides are read', () => {
  const cfg = loadConfig({
    DSH_TREE_BOOK: '/tmp/book',
    DSH_TREE_VIEW_BUDGET: '9000',
    DSH_TREE_ALLOW_COMPLETE_UNEXPANDED: '1',
  });
  assert.equal(cfg.bookDir, '/tmp/book');
  assert.equal(cfg.viewBudget, 9000);
  assert.equal(cfg.allowCompleteUnexpanded, true);
});

test('invalid budget falls back to default', () => {
  assert.equal(loadConfig({ DSH_TREE_VIEW_BUDGET: 'abc' }).viewBudget, 4200);
  assert.equal(loadConfig({ DSH_TREE_VIEW_BUDGET: '100' }).viewBudget, 4200);
});

test('next hint defaults off and can be enabled by book settings', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'tree-cfg-'));
  try {
    mkdirSync(join(dir, 'trees'));
    assert.equal(loadConfig({ DSH_TREE_BOOK: dir }).nextHint, false);
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ nextHint: true }));
    assert.equal(loadConfig({ DSH_TREE_BOOK: dir }).nextHint, true);
    assert.equal(loadConfig({ DSH_TREE_BOOK: dir, DSH_TREE_NEXT_HINT: '0' }).nextHint, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
