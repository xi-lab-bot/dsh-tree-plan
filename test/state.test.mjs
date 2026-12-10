import './_env.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  activeCursor,
  assertUniqueIds,
  completeNode,
  ensureState,
  forgetMemory,
  inheritState,
  saveState,
  findNode,
  gotoNode,
  resetState,
} from '../lib/state.js';
import { renderView } from '../lib/view.js';

const book = {
  id: 'root',
  name: '根树',
  root: {
    id: 'r',
    title: '根',
    text: '根指引',
    children: [
      {
        id: 'r1',
        title: '一',
        text: '第一',
        children: [
          { id: 'r1a', title: '一A', text: 'A' },
          { id: 'r1b', title: '一B', text: 'B' },
        ],
      },
      {
        id: 'r2',
        title: '二',
        text: '第二',
        children: [
          { id: 'r2a', title: '二A', text: '2A' },
          { id: 'r2b', title: '二B', text: '2B' },
        ],
      },
      { id: 'r3', title: '三', text: '第三' },
    ],
  },
};

let counter = 0;
function makeState(tree = book) {
  counter += 1;
  return ensureState(`s${counter}`, () => tree);
}

test('initial cursor is root and view is tree-form', () => {
  const state = makeState();
  const cursor = activeCursor(state);
  assert.equal(cursor.node, 'r');
  const view = renderView(state);
  assert.match(view, /\[r\] /);
  assert.match(view, /←c1\(current\)/);
  assert.match(view, /一/);
});

test('cannot complete a parent before its children have been read', () => {
  const state = makeState();
  assert.throws(() => completeNode(state, 'r'), /Children not read yet/);
});

test('parent can complete once children text is read, without marking them done', () => {
  const state = makeState();
  gotoNode(state, 'r1'); // read r1's own text (children titles shown)
  gotoNode(state, 'r2'); // read r2's text
  gotoNode(state, 'r3'); // read r3's text
  gotoNode(state, 'r');  // back to parent; path expanded
  const result = completeNode(state, 'r');
  assert.equal(result.stopped, true);
  assert.equal(state.tree.root.done, true);
  assert.equal(findNode(state.tree.root, 'r1').done, false);
  assert.equal(findNode(state.tree.root, 'r2').done, false);
});

test('goto marks path expanded and completes advance to next leaf', () => {
  const state = makeState();
  const cursor = activeCursor(state);
  gotoNode(state, 'r1a');
  assert.ok(cursor.expanded.includes('r1a'));
  const result = completeNode(state, 'r1a');
  assert.equal(result.stopped, false);
  assert.equal(cursor.node, 'r1b');
});

test('advance lands on parent after last child, then to next sibling', () => {
  const state = makeState();
  const cursor = activeCursor(state);
  gotoNode(state, 'r1a');
  completeNode(state, 'r1a');
  assert.equal(cursor.node, 'r1b');
  const last = completeNode(state, 'r1b');
  assert.equal(last.stopped, true);
  assert.equal(cursor.node, 'r1');
  completeNode(state, 'r1');
  assert.equal(cursor.node, 'r2a');
});

test('task branch stops advance at its root and never enters another task', () => {
  const state = makeState();
  const cursor = activeCursor(state);
  const root = findNode(state.tree.root, 'r');
  root.children.push({
    id: 'task1:t',
    title: '任务',
    text: '',
    done: false,
    boundary: true,
    children: [
      { id: 'task1:t1', title: 'T1', text: '', done: false },
      { id: 'task1:t2', title: 'T2', text: '', done: false },
    ],
  });
  root.children.push({ id: 'r4', title: '四', text: '第四' });
  gotoNode(state, 'task1:t1');
  cursor.expanded.push('task1:t');
  completeNode(state, 'task1:t1');
  assert.equal(cursor.node, 'task1:t2');
  completeNode(state, 'task1:t2');
  assert.equal(cursor.node, 'task1:t');
  const result = completeNode(state, 'task1:t');
  assert.equal(result.stopped, true);
  assert.equal(cursor.node, 'task1:t');
});

test('completing an expanded task root requires all children done', () => {
  const state = makeState();
  const cursor = activeCursor(state);
  const root = findNode(state.tree.root, 'r');
  root.children.push({
    id: 'task2:t',
    title: '任务二',
    text: '',
    done: false,
    boundary: true,
    children: [{ id: 'task2:t1', title: 'T1', text: '', done: false }],
  });
  gotoNode(state, 'task2:t1');
  cursor.expanded.push('task2:t');
  completeNode(state, 'task2:t1');
  gotoNode(state, 'task2:t');
  completeNode(state, 'task2:t');
  assert.equal(cursor.node, 'task2:t');
});

test('in-memory state is reused per session and can be reset', () => {
  const state = makeState();
  state.rev = 7;
  const same = ensureState(state.session, () => book);
  assert.equal(same.rev, 7);
  resetState(state.session);
  const fresh = ensureState(state.session, () => book);
  assert.equal(fresh.rev, 1);
});

test('assertUniqueIds rejects duplicate ids', () => {
  assert.throws(
    () => assertUniqueIds({ id: 'x', title: 'X', children: [{ id: 'x', title: 'X2' }] }),
    /Duplicate node id/,
  );
});

test('assertUniqueIds rejects ids with colon', () => {
  assert.throws(() => assertUniqueIds({ id: 'a:b', title: 'AB' }), /colon/);
});

test('advance skips already-done siblings and lands on the parent', () => {
  const tree = {
    id: 'root',
    name: '根树',
    root: {
      id: 'r',
      title: '根',
      text: '',
      children: [
        {
          id: 'r1',
          title: '一',
          text: '',
          children: [
            { id: 'r1a', title: '一A', text: '' },
            { id: 'r1b', title: '一B', text: '' },
            { id: 'r1c', title: '一C', text: '' },
          ],
        },
      ],
    },
  };
  const state = makeState(tree);
  findNode(state.tree.root, 'r1a').done = true;
  findNode(state.tree.root, 'r1c').done = true;
  gotoNode(state, 'r1b');
  const result = completeNode(state, 'r1b');
  const cursor = activeCursor(state);
  assert.equal(cursor.node, 'r1');
  assert.equal(result.stopped, true);
  assert.equal(result.reason, 'parent');
  assert.equal(findNode(state.tree.root, 'r1').done, false);
});


test('refreshFromBook updates texts in place, keeps done and structure', async () => {
  const { refreshFromBook } = await import('../lib/state.js');
  const state = {
    rev: 1,
    tree: { id: 'session', root: { id: 'r', title: 'R', text: 'old', children: [{ id: 'sub:a', title: 'A', text: 'old a', done: true }] } },
    cursors: [],
    active: null,
  };
  const books = { root: { root: { id: 'r', title: 'R2', text: 'new root' } }, sub: { root: { id: 'a', title: 'A2', text: 'new a' } } };
  const updated = refreshFromBook(state, (name) => books[name] ?? null);
  assert.equal(updated, 2);
  assert.equal(state.tree.root.text, 'new root');
  assert.equal(state.tree.root.title, 'R2');
  const child = state.tree.root.children[0];
  assert.equal(child.text, 'new a');
  assert.equal(child.done, true);
  assert.equal(state.rev, 2);
});

test('session snapshot restores done marks and reset clears it', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { ensureState, saveState, forgetMemory, resetState } = await import('../lib/state.js');
  const dir = mkdtempSync(join(tmpdir(), 'tree-state-'));
  const prev = process.env.DSH_TREE_STATE_DIR;
  process.env.DSH_TREE_STATE_DIR = dir;
  try {
    const book = () => ({ id: 'root', name: 'Root', root: { id: 'r', title: 'R', text: '', children: [{ id: 'a', title: 'A', text: 'a' }] } });
    const s1 = ensureState('persist-test', book);
    s1.tree.root.children[0].done = true;
    saveState(s1);
    forgetMemory('persist-test');
    const s2 = ensureState('persist-test', () => { throw new Error('must restore from snapshot'); });
    assert.equal(s2.tree.root.children[0].done, true);
    assert.equal(s2.cursors.length, 1);
    const archived = resetState('persist-test');
    assert.equal(archived, join(dir, 'persist-test.json.old'));
    const { existsSync, readFileSync } = await import('node:fs');
    assert.equal(existsSync(join(dir, 'persist-test.json')), false, 'live snapshot removed');
    assert.equal(existsSync(archived), true, 'escape snapshot kept');
    const kept = JSON.parse(readFileSync(archived, 'utf8'));
    assert.equal(kept.state.tree.root.children[0].done, true, 'archive keeps progress');
    assert.throws(() => ensureState('persist-test', () => { throw new Error('no snapshot'); }), /no snapshot/);
  } finally {
    if (prev === undefined) delete process.env.DSH_TREE_STATE_DIR;
    else process.env.DSH_TREE_STATE_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plan inheritance copies the source snapshot, provenance, and refuses to clobber progress', () => {
  const loadBook = () => book;
  const source = ensureState('s-inherit-source', loadBook);
  gotoNode(source, 'r1a');
  const completed = completeNode(source, 'r1a');
  assert.equal(completed.error, undefined);
  saveState(source);

  forgetMemory('s-inherit-source');
  const child = ensureState('s-inherit-child', loadBook);
  assert.equal(findNode(child.tree.root, 'r1a')?.done, false, 'a fresh session starts empty');

  const inherited = inheritState('s-inherit-child', 's-inherit-source', { loadBookTree: null });
  assert.equal(inherited.error, undefined);
  const state = inherited.state;
  assert.equal(state.session, 's-inherit-child');
  assert.equal(state.inheritedFrom.session, 's-inherit-source');
  assert.equal(findNode(state.tree.root, 'r1a')?.done, true, 'done marks are copied');
  assert.equal(activeCursor(state)?.node, activeCursor(source)?.node, 'the cursor is copied');

  const again = inheritState('s-inherit-child', 's-inherit-source');
  assert.match(again.error ?? '', /force:true/);

  const forced = inheritState('s-inherit-child', 's-inherit-source', { force: true });
  assert.equal(forced.error, undefined);

  const missing = inheritState('s-inherit-child', 's-does-not-exist');
  assert.match(missing.error ?? '', /No saved plan/);

  resetState('s-inherit-child');
  resetState('s-inherit-source');
});

test('a seeded session inherits the plan whose fingerprint matches the inherited prefix', () => {
  const loadBook = () => book;
  const parent = ensureState('s-fp-parent', loadBook, null, { cwd: '/work/fp' });
  gotoNode(parent, 'r1a');
  assert.equal(completeNode(parent, 'r1a').error, undefined);
  saveState(parent, { ids: ['u1', 'a1', 'u2'], seq: 42, cwd: '/work/fp' });
  forgetMemory('s-fp-parent');

  const child = ensureState('s-fp-child', loadBook, null, {
    isSeeded: true,
    cwd: '/work/fp',
    readInheritedIds: () => ['older', 'u1', 'a1', 'u2', 'later'],
  });
  assert.equal(child.inheritedFrom?.session, 's-fp-parent');
  assert.equal(child.inheritedFrom?.auto, true);
  assert.equal(findNode(child.tree.root, 'r1a')?.done, true, 'done marks are inherited');

  resetState('s-fp-child');
  resetState('s-fp-parent');
});

test('no fingerprint match, unreadable prefix, or a non-seeded session starts empty', () => {
  const loadBook = () => book;
  const parent = ensureState('s-fp-parent2', loadBook, null, { cwd: '/work/fp2' });
  gotoNode(parent, 'r1a');
  assert.equal(completeNode(parent, 'r1a').error, undefined);
  saveState(parent, { ids: ['p1', 'p2'], seq: 10, cwd: '/work/fp2' });
  forgetMemory('s-fp-parent2');

  const mismatch = ensureState('s-fp-mismatch', loadBook, null, {
    isSeeded: true,
    cwd: '/work/fp2',
    readInheritedIds: () => ['p1', 'x', 'p2'],
  });
  assert.equal(mismatch.inheritedFrom, undefined, 'non-contiguous fingerprint does not match');

  const unreadable = ensureState('s-fp-unreadable', loadBook, null, {
    isSeeded: true,
    cwd: '/work/fp2',
    readInheritedIds: () => { throw new Error('deprecated API gone'); },
  });
  assert.equal(unreadable.inheritedFrom, undefined, 'a failed prefix read never falls back');

  const manual = ensureState('s-fp-manual', loadBook, null, { cwd: '/work/fp2' });
  assert.equal(manual.inheritedFrom, undefined, 'not seeded: starts empty');

  const otherCwd = ensureState('s-fp-other', loadBook, null, {
    isSeeded: true,
    cwd: '/work/elsewhere',
    readInheritedIds: () => ['p1', 'p2'],
  });
  assert.equal(otherCwd.inheritedFrom, undefined, 'different cwd: starts empty');

  const prev = process.env.DSH_TREE_AUTO_INHERIT;
  process.env.DSH_TREE_AUTO_INHERIT = '0';
  try {
    const disabled = ensureState('s-fp-disabled', loadBook, null, {
      isSeeded: true,
      cwd: '/work/fp2',
      readInheritedIds: () => ['p1', 'p2'],
    });
    assert.equal(disabled.inheritedFrom, undefined, 'DSH_TREE_AUTO_INHERIT=0 disables');
    resetState('s-fp-disabled');
  } finally {
    if (prev === undefined) delete process.env.DSH_TREE_AUTO_INHERIT;
    else process.env.DSH_TREE_AUTO_INHERIT = prev;
  }

  resetState('s-fp-parent2');
  resetState('s-fp-mismatch');
  resetState('s-fp-unreadable');
  resetState('s-fp-manual');
  resetState('s-fp-other');
});

test('the longest matching fingerprint wins', () => {
  const loadBook = () => book;
  const short = ensureState('s-fp-short', loadBook, null, { cwd: '/work/fp3' });
  gotoNode(short, 'r1a');
  assert.equal(completeNode(short, 'r1a').error, undefined);
  saveState(short, { ids: ['a1', 'u2'], seq: 5, cwd: '/work/fp3' });

  const long = ensureState('s-fp-long', loadBook, null, { cwd: '/work/fp3' });
  gotoNode(long, 'r2a');
  assert.equal(completeNode(long, 'r2a').error, undefined);
  saveState(long, { ids: ['u1', 'a1', 'u2'], seq: 9, cwd: '/work/fp3' });

  forgetMemory('s-fp-short');
  forgetMemory('s-fp-long');
  const child = ensureState('s-fp-longest', loadBook, null, {
    isSeeded: true,
    cwd: '/work/fp3',
    readInheritedIds: () => ['x', 'u1', 'a1', 'u2', 'y'],
  });
  assert.equal(child.inheritedFrom?.session, 's-fp-long');
  assert.equal(findNode(child.tree.root, 'r2a')?.done, true);
  assert.equal(findNode(child.tree.root, 'r1a')?.done, false);

  resetState('s-fp-short');
  resetState('s-fp-long');
  resetState('s-fp-longest');
});

test('toDomainTree strips progress fields and keeps bilingual text', async () => {
  const { toDomainTree } = await import('../lib/state.js');
  const tree = { id: 'root', name: 'x', root: { id: 'r', title: 'R', title_zh: '根', text: 't', text_zh: '文', done: true, doneAt: 1, children: [{ id: 'a', title: 'A', text: '', stale: true, boundary: true }] } };
  const out = toDomainTree(tree);
  assert.equal(out.root.done, undefined);
  assert.equal(out.root.children[0].stale, undefined);
  assert.equal(out.root.children[0].boundary, undefined);
  assert.equal(out.root.title_zh, '根');
  assert.equal(out.name, 'x');
});
