import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePoint, listHooks, registerHook } from '../lib/hooks.js';

const config = { hookCooldownSteps: 20 };

test('registry validates hooks and lists built-ins', () => {
  assert.throws(() => registerHook({ name: 'x', point: 'nope', predicate: () => true, render: () => '' }));
  assert.throws(() => registerHook({ name: 'x', point: 'step', render: () => '' }));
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

test('book-change reminder fires once per cooldown', () => {
  const state = { hook: {} };
  const first = evaluatePoint('step', { state, config, step: 1, bookChanged: true });
  assert.equal(first.length, 1);
  assert.equal(first[0].key, 'book');
  const second = evaluatePoint('step', { state, config, step: 2, bookChanged: true });
  assert.equal(second.length, 0);
});
