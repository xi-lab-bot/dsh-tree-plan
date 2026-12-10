import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DIFFICULTY_MAX,
  DIFFICULTY_MIN,
  evaluatePoint,
  listHooks,
  makeAnchor,
  registerHook,
  updateDifficulty,
  usageTotal,
} from '../lib/hooks.js';
import { loadStats, saveStats } from '../lib/book.js';

const config = { hookCooldownSteps: 20 };

test('usageTotal uses totalTokens or sums parts, null without usage', () => {
  assert.equal(usageTotal({ totalTokens: 42 }), 42);
  assert.equal(usageTotal({ inputTokens: 10, outputTokens: 5 }), 15);
  assert.equal(usageTotal({}), null);
  assert.equal(usageTotal(null), null);
});

test('difficulty is an EWMA clamped to [0.5, 3]', () => {
  assert.equal(updateDifficulty(1, 2), 1.1);
  assert.ok(updateDifficulty(1, 100) <= DIFFICULTY_MAX);
  assert.ok(updateDifficulty(1, 0.0001) >= DIFFICULTY_MIN);
});

test('registry validates hooks and lists built-ins', () => {
  assert.throws(() => registerHook({ name: 'x', point: 'nope', predicate: () => true, render: () => '' }));
  assert.throws(() => registerHook({ name: 'x', point: 'step', render: () => '' }));
  assert.ok(listHooks('step').includes('budget'));
  assert.ok(listHooks('step').includes('book'));
  assert.deepEqual(listHooks('tool'), []);
});

test('a registered tool-point hook is filtered by its predicate and cooldown', () => {
  let calls = 0;
  registerHook({
    name: 'test-tool-hint',
    point: 'tool',
    predicate: () => { calls += 1; return true; },
    render: () => 'tool hint',
  });
  const state = { hook: {} };
  const first = evaluatePoint('tool', { state, config, step: 1 });
  assert.equal(first.length, 1);
  assert.equal(first[0].text, 'tool hint');
  const second = evaluatePoint('tool', { state, config, step: 2 });
  assert.equal(second.length, 0);
  assert.equal(calls, 2);
});

test('budget reminder fires once per cooldown', () => {
  const state = { hook: {}, anchor: makeAnchor({ tokens: 1000, expected: 1000, now: 0 }), difficulty: { k: 1 } };
  const first = evaluatePoint('step', { state, config, step: 10, tokens: 3000, bookChanged: false });
  assert.equal(first.length, 1);
  assert.equal(first[0].key, 'budget');
  const second = evaluatePoint('step', { state, config, step: 12, tokens: 5000, bookChanged: false });
  assert.equal(second.length, 0);
});

test('book-change reminder fires once per cooldown', () => {
  const state = { hook: {} };
  const first = evaluatePoint('step', { state, config, step: 1, tokens: 0, bookChanged: true });
  assert.equal(first.length, 1);
  assert.equal(first[0].key, 'book');
  const second = evaluatePoint('step', { state, config, step: 2, tokens: 0, bookChanged: true });
  assert.equal(second.length, 0);
});

test('stats sidecar round-trips', () => {
  process.env.DSH_TREE_BOOK = mkdtempSync(join(tmpdir(), 'tree-hooks-book-'));
  saveStats('root', { r: { samples: 3, mean_tokens: 120 } });
  assert.deepEqual(loadStats('root'), { r: { samples: 3, mean_tokens: 120 } });
  assert.deepEqual(loadStats('missing'), {});
});

test('db-size reminder fires only above the configured threshold', () => {
  const state = { hook: {} };
  const cfg = { hookCooldownSteps: 20, dbWarnBytes: 1024 };
  const hit = evaluatePoint('step', { state, config: cfg, step: 1, tokens: 0, dbBytes: 2048 });
  assert.ok(hit.some((notice) => notice.key === 'db'));
  const none = evaluatePoint('step', { state: { hook: {} }, config: cfg, step: 2, tokens: 0, dbBytes: 10 });
  assert.equal(none.length, 0);
});
