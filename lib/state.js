// Session-scoped execution tree state. The plan is a live working aid, not a
// document; the durable artifact is the tree book (see book.js). A per-session
// snapshot exists only so a crash/reload of the same session does not lose the
// cursor and done marks. It is never merged across sessions and never treated
// as a second source of truth.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { getStorage } from './storage.js';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const MAX_NODE_TEXT = 2000;
const SNAPSHOT_VERSION = 1;

const STATES = new Map();

function stateDir() {
  return process.env.DSH_TREE_STATE_DIR ?? join(homedir(), '.dsh', 'tree-plan', 'sessions');
}

function statePath(sessionId) {
  const safe = String(sessionId).replace(/[^A-Za-z0-9._-]/g, '_');
  return join(stateDir(), `${safe}.json`);
}

/** Persist the session snapshot (crash/reload recovery only).
 *  Written to a temp file and renamed into place so a crash mid-write cannot
 *  leave a truncated JSON snapshot (the rename is atomic on one filesystem). */
export function saveState(state, fingerprint = undefined) {
  const store = getStorage();
  if (store !== null) {
    try {
      store.savePlan(state, fingerprint);
    } catch {
      // A failed save must never break a tool call.
    }
    return;
  }
  try {
    mkdirSync(stateDir(), { recursive: true });
    const file = statePath(state.session);
    const tmp = `${file}.tmp`;
    const payload = { version: SNAPSHOT_VERSION, state };
    if (fingerprint !== undefined) payload.fingerprint = fingerprint;
    writeFileSync(tmp, JSON.stringify(payload));
    renameSync(tmp, file);
  } catch {
    // A failed snapshot must never break a tool call.
  }
}

function loadLegacySnapshot(sessionId) {
  try {
    const raw = JSON.parse(readFileSync(statePath(sessionId), 'utf8'));
    const state = raw?.state;
    if (raw?.version !== SNAPSHOT_VERSION) return null;
    if (state === null || typeof state !== 'object') return null;
    if (state.tree?.root === null || typeof state.tree?.root !== 'object') return null;
    if (!Array.isArray(state.cursors) || state.cursors.length === 0) return null;
    return { state, fingerprint: raw?.fingerprint };
  } catch {
    return null;
  }
}

function loadSnapshot(sessionId) {
  const store = getStorage();
  if (store !== null) {
    try {
      const loaded = store.loadPlan(sessionId);
      if (loaded !== null) return loaded;
      // One-time migration: import a snapshot written by the JSON era.
      const legacy = loadLegacySnapshot(sessionId);
      if (legacy !== null) {
        store.savePlan(legacy.state, legacy.fingerprint);
        return legacy.state;
      }
      return null;
    } catch {
      return null;
    }
  }
  try {
    const raw = JSON.parse(readFileSync(statePath(sessionId), 'utf8'));
    const state = raw?.state;
    if (raw?.version !== SNAPSHOT_VERSION) return null;
    if (state === null || typeof state !== 'object') return null;
    if (state.tree?.root === null || typeof state.tree?.root !== 'object') return null;
    if (!Array.isArray(state.cursors) || state.cursors.length === 0) return null;
    return state;
  } catch {
    return null;
  }
}

/** Strip session state (done/expanded/stale/boundary) for storing a domain tree. */
export function toDomainTree(tree) {
  if (tree === null || typeof tree !== 'object' || tree.root === null || typeof tree.root !== 'object') {
    throw new Error('tree has no root');
  }
  const copy = (node) => {
    const out = { id: node.id, title: node.title, text: node.text };
    if (typeof node.title_zh === 'string') out.title_zh = node.title_zh;
    if (typeof node.text_zh === 'string') out.text_zh = node.text_zh;
    if (Array.isArray(node.children)) out.children = node.children.map(copy);
    return out;
  };
  const result = { id: tree.id, root: copy(tree.root) };
  if (typeof tree.name === 'string') result.name = tree.name;
  return result;
}

/** Read a saved plan without loading or creating session state (panel/read-only). */
export function readSnapshot(sessionId) {
  const store = getStorage();
  if (store !== null) {
    try {
      return store.loadPlan(sessionId);
    } catch {
      return null;
    }
  }
  try {
    const raw = JSON.parse(readFileSync(statePath(sessionId), 'utf8'));
    const state = raw?.state;
    if (raw?.version !== SNAPSHOT_VERSION) return null;
    if (state === null || typeof state !== 'object') return null;
    return state;
  } catch {
    return null;
  }
}

function markStale(state, loadBookTree) {
  if (typeof loadBookTree !== 'function') return;
  const trees = new Map();
  const visit = (node) => {
    const sep = node.id.indexOf(':');
    if (sep !== -1) {
      const name = node.id.slice(0, sep);
      const localId = node.id.slice(sep + 1);
      if (!trees.has(name)) trees.set(name, loadBookTree(name));
      const tree = trees.get(name);
      const source = tree === null ? null : findNode(tree.root, localId);
      if (source === null) node.stale = true;
      else delete node.stale;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(state.tree.root);
}

export function now() {
  return Date.now();
}

export function cloneNode(node, prefix = '', treeId = '') {
  const id = prefix ? `${prefix}:${node.id}` : node.id;
  const clone = {
    id,
    title: node.title,
    text: node.text ?? '',
    done: false,
  };
  if (typeof node.title_zh === 'string') clone.title_zh = node.title_zh;
  if (typeof node.text_zh === 'string') clone.text_zh = node.text_zh;
  if (Array.isArray(node.children) && node.children.length > 0) {
    clone.children = node.children.map((child) => cloneNode(child, prefix, treeId));
  }
  if (Array.isArray(node.hooks) && node.hooks.length > 0) {
    clone.hooks = node.hooks.map((hook) => ({ ...hook }));
  }
  return clone;
}

function indexOfSubsequence(haystack, needle) {
  if (!Array.isArray(needle) || needle.length === 0) return -1;
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * A seeded session (DSH fork / seeded start) has no parent id in its header.
 * We inherit a parent plan only when the fork's inherited event prefix contains
 * the parent snapshot's message-id fingerprint (the last few message ids saved
 * with it). No fingerprint match -> start empty; we never guess.
 *
 * The read of the inherited prefix uses DSH's synchronous event-read API, which
 * is deprecated. If that API is missing or throws, auto-inheritance is skipped
 * entirely (explicit plan_inherit remains the fallback).
 */
function fingerprintInherit(sessionId, options) {
  if (options?.isSeeded !== true) return null;
  if (process.env.DSH_TREE_AUTO_INHERIT === '0') return null;
  if (typeof options.readInheritedIds !== 'function') return null;
  let inheritedIds;
  try {
    inheritedIds = options.readInheritedIds();
  } catch {
    return null;
  }
  if (!Array.isArray(inheritedIds) || inheritedIds.length === 0) return null;
  const cwd = typeof options.cwd === 'string' ? options.cwd : '';
  const store = getStorage();
  if (store !== null) {
    let parent = null;
    try {
      parent = store.findInherited(inheritedIds, cwd);
    } catch {
      return null;
    }
    if (parent === null) return null;
    const copied = structuredClone(parent);
    copied.session = sessionId;
    copied.inheritedFrom = { session: parent.session, at: now(), auto: true };
    copied.rev = (copied.rev ?? 0) + 1;
    return copied;
  }
  let files;
  try {
    files = readdirSync(stateDir()).filter((name) => name.endsWith('.json'));
  } catch {
    return null;
  }
  let best = null;
  for (const name of files) {
    const file = join(stateDir(), name);
    let raw;
    let mtime = 0;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
      mtime = statSync(file).mtimeMs;
    } catch {
      continue;
    }
    if (raw?.version !== SNAPSHOT_VERSION) continue;
    const state = raw?.state;
    if (state === null || typeof state !== 'object') continue;
    if (state.tree?.root === null || typeof state.tree?.root !== 'object') continue;
    if ((state.cwd ?? '') !== cwd) continue;
    if (!hasProgress(state)) continue;
    const ids = Array.isArray(raw?.fingerprint?.ids) ? raw.fingerprint.ids : null;
    if (ids === null || ids.length < 2) continue;
    if (indexOfSubsequence(inheritedIds, ids) === -1) continue;
    if (best === null || ids.length > best.score || (ids.length === best.score && mtime > best.mtime)) {
      best = { state, score: ids.length, mtime };
    }
  }
  if (best === null) return null;
  const copied = structuredClone(best.state);
  copied.session = sessionId;
  copied.inheritedFrom = { session: best.state.session, at: now(), auto: true };
  copied.rev = (copied.rev ?? 0) + 1;
  return copied;
}

/**
 * Load (or create) the in-memory tree for a session from the book root.
 * @param {string} sessionId
 * @param {() => {id:string,name?:string,root:object}} loadBookRoot
 * @param {(name: string) => object|null} [loadBookTree]
 * @param {{isSeeded?: boolean, cwd?: string, readInheritedIds?: () => string[]}} [options]
 */
export function ensureState(sessionId, loadBookRoot, loadBookTree, options = {}) {
  const existing = STATES.get(sessionId);
  if (existing !== undefined) return existing;
  const snapshot = loadSnapshot(sessionId);
  if (snapshot !== null) {
    snapshot.session = sessionId;
    markStale(snapshot, loadBookTree);
    STATES.set(sessionId, snapshot);
    return snapshot;
  }
  const inherited = fingerprintInherit(sessionId, options);
  if (inherited !== null) {
    markStale(inherited, loadBookTree);
    STATES.set(sessionId, inherited);
    saveState(inherited);
    return inherited;
  }
  const bookTree = loadBookRoot();
  assertUniqueIds(bookTree.root);
  const root = cloneNode(bookTree.root, '', bookTree.id);
  const cursor = {
    id: 'c1',
    node: root.id,
    expanded: [root.id],
    status: 'active',
    createdAt: now(),
  };
  const state = {
    session: sessionId,
    cwd: typeof options.cwd === 'string' ? options.cwd : undefined,
    tree: { id: bookTree.id, name: bookTree.name, root },
    cursors: [cursor],
    active: cursor.id,
    rev: 1,
    history: [],
  };
  STATES.set(sessionId, state);
  saveState(state);
  return state;
}

/** True when a saved snapshot exists for the session (memory may be empty after a reload). */
export function hasSnapshot(sessionId) {
  return loadSnapshot(sessionId) !== null;
}

/** True when any node in the plan is marked done. */
export function hasProgress(state) {
  let done = false;
  walk(state.tree.root, (node) => {
    if (node.done) done = true;
  });
  return done;
}

/**
 * Copy another session's last saved plan into this session (fork/branch aid).
 * The source id is explicit; the host does not expose the fork parent id.
 * Refuses to clobber a plan that already has done nodes unless force is true.
 * @param {string} sessionId
 * @param {string} sourceId
 * @param {{force?: boolean, loadBookTree?: (name: string) => object|null}} [options]
 * @returns {{state: object}|{error: string}}
 */
export function inheritState(sessionId, sourceId, options = {}) {
  const source = typeof sourceId === 'string' ? sourceId.trim() : '';
  if (source === '') return { error: 'plan_inherit needs a source session id.' };
  if (source === sessionId) return { error: 'The source session is this session; nothing to inherit.' };
  const snapshot = loadSnapshot(source);
  if (snapshot === null) return { error: `No saved plan for session ${source}.` };
  const current = STATES.get(sessionId);
  if (current !== undefined && hasProgress(current) && options.force !== true) {
    return { error: 'The current plan already has done nodes; pass force:true to replace it.' };
  }
  const copied = structuredClone(snapshot);
  copied.session = sessionId;
  copied.inheritedFrom = { session: source, at: now() };
  copied.rev = (copied.rev ?? 0) + 1;
  markStale(copied, options.loadBookTree);
  STATES.set(sessionId, copied);
  saveState(copied);
  return { state: copied };
}

/** Forget a session's in-memory tree (test/reload helper); keeps the snapshot. */
export function forgetMemory(sessionId) {
  STATES.delete(sessionId);
}

/** Discard a session's plan: memory and live snapshot. The previous snapshot is
 *  kept as `<file>.old` (best effort) so a mistaken reset stays recoverable by
 *  hand -- the escape hatch the principal asked for; it is not loaded
 *  automatically and is overwritten by the next reset. */
export function resetState(sessionId) {
  STATES.delete(sessionId);
  const store = getStorage();
  if (store !== null) {
    try {
      store.archiveAndDelete(sessionId);
    } catch {
      // ignore: memory is already clear
    }
    return null;
  }
  const file = statePath(sessionId);
  try {
    if (!existsSync(file)) return null;
    const archived = `${file}.old`;
    renameSync(file, archived);
    return archived;
  } catch {
    return null;
  }
}

export function peekState(sessionId) {
  return STATES.get(sessionId) ?? null;
}

/**
 * Re-read title/text (including _zh variants) for nodes that came from the
 * book, keeping structure, done marks and cursors. A session tree is a copy;
 * when the book is corrected, this is the honest way to update the copy
 * instead of filtering the display.
 */
export function refreshFromBook(state, loadBookTree) {
  const trees = new Map();
  let updated = 0;
  const visit = (node) => {
    const sep = node.id.indexOf(':');
    const bookName = sep === -1 ? 'root' : node.id.slice(0, sep);
    const localId = sep === -1 ? node.id : node.id.slice(sep + 1);
    if (!trees.has(bookName)) {
      let tree = null;
      try { tree = loadBookTree(bookName); } catch { tree = null; }
      trees.set(bookName, tree);
    }
    const tree = trees.get(bookName);
    const source = tree === null ? null : findNode(tree.root, localId);
    if (source !== null) {
      node.title = source.title;
      node.text = source.text;
      node.title_zh = source.title_zh;
      node.text_zh = source.text_zh;
      updated += 1;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(state.tree.root);
  state.rev += 1;
  return updated;
}

export function walk(node, fn) {
  fn(node);
  for (const child of node.children ?? []) walk(child, fn);
}

export function findNode(root, id) {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const hit = findNode(child, id);
    if (hit !== null) return hit;
  }
  return null;
}

export function findParent(root, id, parent = null) {
  if (root.id === id) return parent;
  for (const child of root.children ?? []) {
    const hit = findParent(child, id, root);
    if (hit !== null) return hit;
  }
  return null;
}

export function pathTo(root, id) {
  if (root.id === id) return [root];
  for (const child of root.children ?? []) {
    const path = pathTo(child, id);
    if (path !== null) return [root, ...path];
  }
  return null;
}

export function activeCursor(state) {
  return state.cursors.find((cursor) => cursor.id === state.active) ?? null;
}

export function topLevelChild(root, id) {
  const path = pathTo(root, id);
  return path !== null && path.length > 1 ? path[1] : null;
}

export function nextSibling(root, node) {
  const parent = findParent(root, node.id);
  const siblings = parent === null ? [root] : (parent.children ?? []);
  const index = siblings.findIndex((item) => item.id === node.id);
  return index >= 0 ? siblings[index + 1] ?? null : null;
}

export function subtreeDone(node) {
  if (node.children === undefined || node.children.length === 0) return node.done === true;
  return node.done === true && node.children.every(subtreeDone);
}

export function countNodes(root) {
  let count = 0;
  walk(root, () => {
    count += 1;
  });
  return count;
}

export function assertUniqueIds(root) {
  const seen = new Set();
  walk(root, (node) => {
    if (typeof node.id !== 'string' || node.id.trim().length === 0) {
      throw new Error('Node id must be a non-empty string');
    }
    if (node.id.includes(':')) {
      throw new Error(`Node id must not contain a colon: ${node.id}`);
    }
    if (typeof node.title !== 'string' || node.title.trim().length === 0) {
      throw new Error(`Node title is empty: ${node.id}`);
    }
    if (seen.has(node.id)) {
      throw new Error(`Duplicate node id: ${node.id}`);
    }
    seen.add(node.id);
  });
  return seen.size;
}

export function isExpanded(cursor, nodeId) {
  return cursor.expanded.includes(nodeId);
}

export function markExpanded(cursor, nodeId) {
  if (!cursor.expanded.includes(nodeId)) cursor.expanded.push(nodeId);
}

export function markPathExpanded(state, cursor, nodeId) {
  const path = pathTo(state.tree.root, nodeId);
  if (path === null) return;
  for (const node of path) markExpanded(cursor, node.id);
}

function firstUndoneLeaf(node) {
  if (node.children === undefined || node.children.length === 0) return node;
  for (const child of node.children) {
    if (!subtreeDone(child)) return firstUndoneLeaf(child);
  }
  return node.children[0];
}

function advanceAfterComplete(state, cursor, node) {
  const root = state.tree.root;
  if (node.id === root.id) return { stopped: true, reason: 'root', at: node.id };
  const branchRoot = topLevelChild(root, node.id);
  if (branchRoot !== null && branchRoot.boundary === true && branchRoot.id === node.id) {
    return { stopped: true, reason: 'boundary', at: node.id };
  }
  const parent = findParent(root, node.id);
  const siblings = parent === null ? [root] : (parent.children ?? []);
  const index = siblings.findIndex((item) => item.id === node.id);
  const sibling = siblings.slice(index + 1).find((item) => !subtreeDone(item)) ?? null;
  if (sibling !== null) {
    cursor.node = firstUndoneLeaf(sibling).id;
    markPathExpanded(state, cursor, cursor.node);
    markExpanded(cursor, sibling.id);
    return { stopped: false, reason: 'sibling', at: cursor.node };
  }
  if (parent === null) return { stopped: true, reason: 'root', at: node.id };
  cursor.node = parent.id;
  markPathExpanded(state, cursor, cursor.node);
  return { stopped: true, reason: 'parent', at: parent.id };
}

function readEver(state, nodeId) {
  return state.cursors.some((cursor) => cursor.expanded.includes(nodeId));
}

/**
 * A child counts as "read" when its body has entered context at least once
 * (any cursor). A child with no text still needs to have been visited if it
 * has children (an empty branch must not hide its subtree).
 */
function childRead(state, child) {
  const text = typeof child.text === 'string' ? child.text.trim() : '';
  const hasChildren = Array.isArray(child.children) && child.children.length > 0;
  if (text.length === 0 && !hasChildren) return true;
  return readEver(state, child.id);
}

export function completeNode(state, nodeId, { allowUnexpanded = false } = {}) {
  const cursor = activeCursor(state);
  if (cursor === null) throw new Error('No active cursor; use plan_cursor action=activate first');
  const node = findNode(state.tree.root, nodeId);
  if (node === null) throw new Error(`Node not found: ${nodeId}`);
  if (cursor.node !== nodeId) {
    throw new Error(`Only the node under the active cursor can complete (current ${cursor.node}); plan_goto ${nodeId} first`);
  }
  if (node.children !== undefined && node.children.length > 0) {
    if (!allowUnexpanded && !isExpanded(cursor, node.id)) {
      throw new Error('Node not expanded (children were never shown in context); plan_status or plan_goto first');
    }
    const unread = node.children.filter((child) => !childRead(state, child));
    if (unread.length > 0) {
      throw new Error(`Children not read yet: ${unread.map((child) => `${child.title}(${child.id})`).join(', ')}; read their text first (plan_goto ...; done marks are not required, only that the text entered context)`);
    }
  }
  node.done = true;
  node.doneAt = now();
  state.rev += 1;
  state.history.push({ at: now(), action: 'complete', node: node.id, cursor: cursor.id });
  return advanceAfterComplete(state, cursor, node);
}

export function gotoNode(state, nodeId, cursorId) {
  const cursor = state.cursors.find((item) => item.id === (cursorId ?? state.active));
  if (cursor === undefined) throw new Error(`Cursor not found: ${cursorId}`);
  const node = findNode(state.tree.root, nodeId);
  if (node === null) throw new Error(`Node not found: ${nodeId}`);
  cursor.node = nodeId;
  markPathExpanded(state, cursor, nodeId);
  markExpanded(cursor, nodeId);
  state.rev += 1;
  state.history.push({ at: now(), action: 'goto', node: nodeId, cursor: cursor.id });
  return cursor;
}

export function insertNode(root, parentId, node) {
  const parent = findNode(root, parentId);
  if (parent === null) throw new Error(`Parent node not found: ${parentId}`);
  parent.children = parent.children ?? [];
  parent.children.push(node);
  return node;
}

export function removeNode(root, nodeId) {
  const parent = findParent(root, nodeId);
  if (parent === null) throw new Error('Cannot delete the root node');
  parent.children = (parent.children ?? []).filter((child) => child.id !== nodeId);
}
