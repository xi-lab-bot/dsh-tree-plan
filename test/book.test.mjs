import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bookCatalog, listBookTrees, loadBookRoot, loadBookTree } from '../lib/book.js';

function makeBook(files) {
  const dir = mkdtempSync(join(tmpdir(), 'tree-book-'));
  process.env.DSH_TREE_BOOK = dir;
  mkdirSync(join(dir, 'trees'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, 'trees', name), body);
  }
  return dir;
}

const validTree = (id) => JSON.stringify({ id, name: id, root: { id: 'r', title: 'R', text: '' } });

test('listBookTrees lists only json trees, sorted', () => {
  makeBook({
    'b.json': validTree('b'),
    'a.json': validTree('a'),
    'readme.md': 'x',
  });
  assert.deepEqual(listBookTrees(), ['a', 'b']);
  assert.equal(loadBookTree('a')?.id, 'a');
  assert.equal(loadBookTree('missing'), null);
});

test('loadBookTree rejects malformed JSON with a clear error', () => {
  makeBook({ 'broken.json': '{not json' });
  assert.throws(() => loadBookTree('broken'), /is not valid JSON/);
});

test('loadBookTree rejects an invalid tree shape with a clear error', () => {
  makeBook({ 'shape.json': JSON.stringify({ id: 'shape', root: [] }) });
  assert.throws(() => loadBookTree('shape'), /invalid shape/);
});

test('loadBookRoot requires a root tree', () => {
  makeBook({ 'a.json': JSON.stringify({ id: 'a', name: 'a', root: { id: 'r', title: 'R', text: '' } }) });
  assert.throws(() => loadBookRoot(), /No root tree in the book/);
});

test('loadBookRoot reads trees/root.json from the configured book', () => {
  const dir = makeBook({
    'root.json': JSON.stringify({ id: 'root', name: 'root', root: { id: 'r', title: 'R', text: '' } }),
  });
  assert.equal(loadBookRoot().root.id, 'r');
  assert.equal(process.env.DSH_TREE_BOOK, dir);
});

test('bookCatalog lists tree ids with titles and trigger lines', () => {
  makeBook({
    'a.json': JSON.stringify({ id: 'a', name: 'A', root: { id: 'r', title: 'Alpha', text: 'Use for alpha work.\nsecond line' } }),
    'b.json': JSON.stringify({ id: 'b', name: 'B', root: { id: 'r', title: 'Beta', text: 'Use for beta.' } }),
  });
  const cat = bookCatalog();
  assert.deepEqual(cat.map((c) => c.tree), ['a', 'b']);
  assert.equal(cat[0].title, 'Alpha');
  assert.equal(cat[0].trigger, 'Use for alpha work.');
  assert.equal(cat[1].trigger, 'Use for beta.');
});

test('bookCatalog clips long triggers and keeps titles', () => {
  makeBook({
    'long.json': JSON.stringify({ id: 'long', name: 'Long', root: { id: 'r', title: 'Long', text: 'x'.repeat(200) } }),
  });
  const cat = bookCatalog(80);
  assert.equal(cat[0].trigger.length, 80);
  assert.equal(cat[0].title, 'Long');
});
