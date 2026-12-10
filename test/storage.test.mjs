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

test('stats upsert and read', () => {
  const store = open();
  store.saveStats('root', { r: { samples: 2, mean_tokens: 120, mean_rounds: 1.5 } });
  store.saveStats('root', { r: { samples: 3, mean_tokens: 140, mean_rounds: 1.6 } });
  const stats = store.getStats('root');
  assert.equal(stats.r.samples, 3);
  assert.equal(stats.r.mean_tokens, 140);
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

test('domain tree requires provenance and fills it down the tree', () => {
  const store = open();
  const provenance = { kind: 'session', session: 's1', turn: 3, task: 'wire hooks', evidence: ['m123'] };
  const tree = {
    id: 'domain:04', name: '04 domain', root: {
      id: 'd', title: 'Domain root', text: '', children: [{ id: 'd1', title: 'Note', text: 'x' }],
    },
  };
  store.saveDomainTree({ id: 'domain:04', scope: 'project', name: '04', tree, provenance });
  const loaded = store.loadDomainTree('domain:04');
  assert.equal(loaded.scope, 'project');
  assert.equal(loaded.tree.root.provenance.kind, 'session');
  assert.equal(loaded.tree.root.children[0].provenance.session, 's1');
  assert.throws(() => store.saveDomainTree({ id: 'bad', tree: { root: { id: 'r', title: '', text: '' } } }), /provenance/);
  assert.deepEqual(store.listDomainTrees('project').map((row) => row.id), ['domain:04']);
  store.deleteDomainTree('domain:04');
  assert.equal(store.loadDomainTree('domain:04'), null);
});

test('promotion edge requires a decision and stores evidence', () => {
  const store = open();
  store.recordPromotion({ domain_tree: 'domain:04', domain_node: 'd1', global_tree: 'requirements', global_node: 'req-restate', decision: 'merge', evidence: 'm123' });
  const rows = store.listPromotions();
  assert.equal(rows[0].decision, 'merge');
  assert.equal(rows[0].evidence, 'm123');
  assert.throws(() => store.recordPromotion({ decision: 'maybe' }), /decision/);
});

test('declared void is appended with a reason, never edits raw rows', () => {
  const store = open();
  store.recordVoid({ session: 's-void', node: 'r3-1', samples: 2, tokens: 1234, reason: 'wrong cursor' });
  const rows = store.listVoids('s-void');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'wrong cursor');
  assert.equal(rows[0].samples, 2);
});
