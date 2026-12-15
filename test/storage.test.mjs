import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configureStorage, getStorage } from '../lib/storage.js';

const dir = mkdtempSync(join(tmpdir(), 'tree-plan-db-'));
const dbPath = join(dir, 'test.db');

function open() {
  const result = configureStorage(dbPath);
  assert.equal(result.kind, 'sqlite', result.error ?? '');
  const store = getStorage();
  assert.notEqual(store, null);
  return store;
}

function plan(session, extra = {}) {
  return {
    session,
    cwd: '/tmp/project',
    tree: { id: 'root', root: { id: 'r', title: 'Root', text: '', children: [] } },
    cursors: [{ id: 'c1', node: 'r', expanded: ['r'], status: 'active' }],
    rev: 1,
    ...extra,
  };
}

after(() => {
  configureStorage('json');
  rmSync(dir, { recursive: true, force: true });
});

test('sqlite storage opens and migrates', () => {
  open();
});

test('corrupt database is quarantined and falls back to JSON', () => {
  const badDir = mkdtempSync(join(tmpdir(), 'tree-plan-corrupt-'));
  const badPath = join(badDir, 'bad.db');
  writeFileSync(badPath, 'this is definitely not a sqlite database');
  const result = configureStorage(badPath);
  assert.equal(result.kind, 'json');
  assert.match(result.error ?? '', /not a database|malformed/i);
  assert.equal(typeof result.quarantined, 'string');
  assert.ok(existsSync(result.quarantined));
  assert.equal(getStorage(), null);
  rmSync(badDir, { recursive: true, force: true });
});

test('plan roundtrip through sqlite', () => {
  const store = open();
  store.savePlan(plan('s-db-1', { rev: 3, difficulty: 1.2, hook: { lastEmit: {} } }), { ids: ['m1', 'm2', 'm3'] });
  assert.equal(store.hasPlan('s-db-1'), true);
  const loaded = store.loadPlan('s-db-1');
  assert.equal(loaded.rev, 3);
  assert.equal(loaded.tree.root.id, 'r');
  assert.equal(loaded.cursors[0].status, 'active');
  assert.equal(loaded.cwd, '/tmp/project');
});

test('archive and delete keeps a payload and clears the plan', () => {
  const store = open();
  store.savePlan(plan('s-db-2'));
  assert.equal(store.archiveAndDelete('s-db-2'), true);
  assert.equal(store.hasPlan('s-db-2'), false);
  assert.equal(store.archiveAndDelete('s-db-2'), false);
});

test('lineage fingerprint finds the parent plan', () => {
  const store = open();
  store.savePlan(plan('s-db-parent'), { ids: ['a', 'b', 'c'] });
  const found = store.findInherited(['x', 'a', 'b', 'c', 'y'], '/tmp/project');
  assert.equal(found.session, 's-db-parent');
  assert.equal(store.findInherited(['x', 'a', 'b', 'c', 'y'], '/other'), null);
});

test('json fallback still works', () => {
  const result = configureStorage('json');
  assert.equal(result.kind, 'json');
  assert.equal(getStorage(), null);
});

