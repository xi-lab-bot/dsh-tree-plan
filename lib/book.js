// Read-only access to the tree book: a git-managed folder of tree JSON files.
// The book holds reusable, project-independent trees; loading a tree clones it
// into the live session tree (state.js).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig } from './config.js';
import { getStorage } from './storage.js';

export function bookDir() {
  return loadConfig().bookDir;
}

export function bookTreePath(treeId) {
  return join(bookDir(), 'trees', `${treeId}.json`);
}

export function isValidNode(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  if (typeof node.id !== 'string' || node.id.length === 0) return false;
  if (typeof node.title !== 'string') return false;
  if (node.text !== undefined && typeof node.text !== 'string') return false;
  if (node.children !== undefined) {
    if (!Array.isArray(node.children)) return false;
    return node.children.every(isValidNode);
  }
  return true;
}

export function isValidTree(tree) {
  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) return false;
  if (typeof tree.id !== 'string' || tree.id.length === 0) return false;
  if (typeof tree.name !== 'string') return false;
  return isValidNode(tree.root);
}

export function loadBookTree(treeId) {
  const file = bookTreePath(treeId);
  if (!existsSync(file)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(
      `Book tree "${treeId}" is not valid JSON (${file}): ${error instanceof Error ? error.message : String(error)}. Fix it or run \`node scripts/doctor.js --dir ${join(bookDir(), 'trees')}\`.`,
    );
  }
  if (!isValidTree(parsed)) {
    throw new Error(
      `Book tree "${treeId}" has an invalid shape (${file}): expected {id, name, root} with root {id, title, text, children?}. Run \`node scripts/doctor.js\` against it.`,
    );
  }
  return parsed;
}

export function listBookTrees() {
  const dir = join(bookDir(), 'trees');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -5))
    .sort();
}

export function bookCatalog(clip = 80) {
  const out = [];
  for (const name of listBookTrees()) {
    try {
      const tree = loadBookTree(name);
      if (tree === null || typeof tree !== 'object') continue;
      const root = tree.root ?? tree;
      out.push({
        tree: name,
        title: typeof root.title === 'string' ? root.title : name,
        ...(typeof root.title_zh === 'string' ? { title_zh: root.title_zh } : {}),
        trigger: typeof root.text === 'string' ? root.text.split('\n')[0].slice(0, clip) : '',
        ...(typeof root.text_zh === 'string' ? { trigger_zh: root.text_zh.split('\n')[0].slice(0, clip) } : {}),
      });
    } catch {
      out.push({ tree: name, title: name, trigger: '' });
    }
  }
  return out;
}

export function loadBookRoot() {
  const tree = loadBookTree('root');
  if (tree === null) {
    throw new Error(`No root tree in the book; create ${bookTreePath('root')} first`);
  }
  return tree;
}


/** Node statistics sidecar: part of the book, committed in batches. */
export function statsPath(treeId) {
  return join(bookDir(), 'trees', `${treeId}.stats.json`);
}

export function bookStats(treeId) {
  const tree = loadBookTree(treeId);
  return tree !== null && tree !== undefined && tree.stats === true;
}

export function loadStats(treeId) {
  const store = getStorage();
  if (store !== null) {
    try {
      return store.getStats(treeId);
    } catch {
      return {};
    }
  }
  const file = statsPath(treeId);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    const nodes = parsed?.nodes;
    return nodes !== null && typeof nodes === 'object' ? nodes : {};
  } catch {
    return {};
  }
}

export function saveStats(treeId, nodes) {
  const store = getStorage();
  if (store !== null) {
    try {
      store.saveStats(treeId, nodes);
    } catch {
      // Statistics must never break a tool call.
    }
    return;
  }
  try {
    mkdirSync(join(bookDir(), 'trees'), { recursive: true });
    const file = statsPath(treeId);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ version: 1, nodes }, null, 2)}\n`);
    renameSync(tmp, file);
  } catch {
    // Statistics must never break a tool call.
  }
}

/** Cheap fingerprint of the book tree files (name + size + mtime). */
export function bookFingerprint() {
  const dir = join(bookDir(), 'trees');
  if (!existsSync(dir)) return '';
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => {
      try {
        const info = statSync(join(dir, file));
        return `${file}:${info.size}:${Math.trunc(info.mtimeMs)}`;
      } catch {
        return `${file}:?`;
      }
    })
    .join('|');
}
