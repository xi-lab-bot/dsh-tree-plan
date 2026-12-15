import { activeCursor, findNode, markExpanded, pathTo } from './state.js';
import { normalizeLang, resolveText, resolveTitle } from './i18n.js';

const DEFAULT_BUDGET = 4200;

/** Resolve a node text for display. */
function visibleText(_state, node, locale) {
  return resolveText(node, locale);
}

const LABELS = {
  en: {
    current: '◀ current',
    done: '✓done',
    noCursor: '(no active cursor; use plan_cursor activate to choose one)',
    missing: '(cursor node missing; inspect the state manually)',
    cockpit: (n) => `Cockpit (${n} cursor${n === 1 ? '' : 's'}; * = active):`,
  },
  zh: {
    current: '◀ 当前',
    done: '✓完成',
    noCursor: '（无活动游标；用 plan_cursor action=activate 选一个）',
    missing: '（游标节点不存在；请检查状态）',
    cockpit: (n) => `驾驶舱（${n} 个游标，* 为活动）：`,
  },
};

function clip(text, room) {
  if (room <= 0) return '';
  if (text.length <= room) return text;
  return `${text.slice(0, Math.max(0, room - 1))}…`;
}

function pushText(lines, prefix, text) {
  const [first, ...rest] = text.split('\n');
  lines.push(`${prefix}└─ ${first}`);
  for (const line of rest) lines.push(`${prefix}   ${line}`);
}

/** One line per node: [id] title, ✓ when done, ←cN(current) at cursors. */
function nodeLine(node, byNode, locale, L, branch) {
  const marks = (byNode.get(node.id) ?? [])
    .map((cursor) => `←${cursor.id}${cursor.status === 'active' ? '(current)' : ''}`)
    .join(' ');
  const done = node.done === true ? ' ✓' : '';
  const stale = node.stale === true ? ' ⚠stale' : '';
  return `${branch}[${node.id}] ${resolveTitle(node, locale)}${done}${stale}${marks ? ` ${marks}` : ''}`;
}

function cursorIndex(state) {
  const byNode = new Map();
  for (const cursor of state.cursors) {
    const list = byNode.get(cursor.node) ?? [];
    list.push(cursor);
    byNode.set(cursor.node, list);
  }
  return byNode;
}

function dfsOrder(root) {
  const order = new Map();
  let index = 0;
  const walk = (node) => {
    order.set(node.id, index++);
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return order;
}

/**
 * The agent view: a window over the future.
 *  - ancestors: titles only
 *  - past siblings: titles only
 *  - current node: full text
 *  - current node's children and later siblings: full subtrees, leaf text inlined
 *  - budget clips future leaf text from the tail; the current node is never clipped
 */
export function renderView(state, { budget = DEFAULT_BUDGET, lang = 'en', collect = null } = {}) {
  const locale = normalizeLang(lang, 'en');
  const L = LABELS[locale];
  const cursor = activeCursor(state);
  if (cursor === null) {
    return `${renderFullTree(state, { lang: locale })}\n\n${L.noCursor}`;
  }
  if (findNode(state.tree.root, cursor.node) === null) return L.missing;
  markExpanded(cursor, cursor.node);

  const root = state.tree.root;
  const path = pathTo(root, cursor.node);
  if (path === null) return L.missing;
  const pathIds = new Set(path.map((node) => node.id));
  const pathIndex = new Map(path.map((node, index) => [node.id, index]));
  const order = dfsOrder(root);
  const targetIndex = order.get(cursor.node);
  const byNode = cursorIndex(state);
  const lines = [];
  let remaining = budget;

  const walk = (node, prefix, isLast, isRoot, isCurrent) => {
    const branch = isRoot ? '' : `${prefix}${isLast ? '└─ ' : '├─ '}`;
    lines.push(nodeLine(node, byNode, locale, L, branch));

    const onPath = pathIds.has(node.id);
    const before = order.get(node.id) < targetIndex;
    const children = node.children ?? [];

    // Past nodes that are not on the cursor path: title only.
    if (before && !onPath) return;

    const childPrefix = isRoot ? '' : prefix + (isLast ? '   ' : '│  ');
    // The active step's own guidance is always shown, branch or leaf.
    if (isCurrent) {
      const own = visibleText(state, node, locale);
      if (own.length > 0) {
        pushText(lines, childPrefix, own);
        if (collect !== null) collect.push(node.id);
      }
    }

    // An ancestor: keep the cursor path child, past siblings as titles, future
    // siblings as full subtrees.
    if (before && onPath) {
      const pathChildId = path[pathIndex.get(node.id) + 1]?.id;
      children.forEach((child, index) => {
        const childLast = index === children.length - 1;
        if (child.id === pathChildId) {
          walk(child, childPrefix, childLast, false, child.id === cursor.node);
        } else if (order.get(child.id) < targetIndex) {
          lines.push(nodeLine(child, byNode, locale, L, `${childPrefix}${childLast ? '└─ ' : '├─ '}`));
        } else {
          walk(child, childPrefix, childLast, false, false);
        }
      });
      return;
    }

    // Current node and everything after it: full subtrees.
    if (children.length === 0) {
      const text = visibleText(state, node, locale);
      if (text.length === 0) return;
      if (isCurrent) return; // already emitted above
      if (remaining <= 0) return;
      const shown = clip(text, remaining);
      remaining -= shown.length;
      pushText(lines, childPrefix, shown);
      if (collect !== null && shown === text) collect.push(node.id);
      return;
    }
    children.forEach((child, index) => walk(child, childPrefix, index === children.length - 1, false, false));
  };

  walk(root, '', true, true, cursor.node === root.id);
  return lines.join('\n');
}

/**
 * The cockpit: every cursor on one line, titles only, no guidance text.
 * Same renderer family as the window; used when several cursors exist so the
 * model can see the parallel state without paying for all the text.
 */
export function renderCockpit(state, { lang = 'en' } = {}) {
  const locale = normalizeLang(lang, 'en');
  const L = LABELS[locale];
  if (state.cursors.length === 0) return L.noCursor;
  const lines = [L.cockpit(state.cursors.length)];
  for (const cursor of state.cursors) {
    const marker = cursor.status === 'active' ? '*' : ' ';
    const node = findNode(state.tree.root, cursor.node);
    const path = pathTo(state.tree.root, cursor.node);
    const pathText = path === null ? L.missing : path.map((n) => resolveTitle(n, locale)).join(' › ');
    const current = node === null ? L.missing : `[${node.id}] ${resolveTitle(node, locale)}`;
    lines.push(`${marker} ${cursor.id}  ${pathText}  ▸ ${current}`);
  }
  return lines.join('\n');
}

/** Full tree, for the human sidebar and for debugging: every node, ids, ✓,
 *  cursor markers, and leaf guidance. The panel renders this as 完整树; the
 *  agent only ever receives the window above. */
export function renderFullTree(state, { lang = 'en' } = {}) {
  const locale = normalizeLang(lang, 'en');
  const byNode = cursorIndex(state);
  const lines = [];
  const walk = (node, prefix, isLast, isRoot) => {
    const branch = isRoot ? '' : `${prefix}${isLast ? '└─ ' : '├─ '}`;
    lines.push(nodeLine(node, byNode, locale, LABELS[locale], branch));
    const children = node.children ?? [];
    const childPrefix = isRoot ? '' : prefix + (isLast ? '   ' : '│  ');
    if (children.length === 0) {
      const text = visibleText(state, node, locale);
      if (text.length > 0) pushText(lines, childPrefix, text);
      return;
    }
    children.forEach((child, index) => walk(child, childPrefix, index === children.length - 1, false));
  };
  walk(state.tree.root, '', true, true);
  return lines.join('\n');
}

export function childProgress(node) {
  const children = node?.children ?? [];
  const done = children.filter((child) => child.done === true).length;
  return { done, total: children.length };
}

export function progressFor(state) {
  const cursor = activeCursor(state);
  if (cursor === null) return { current: { done: 0, total: 0 }, parent: { done: 0, total: 0 } };
  const node = findNode(state.tree.root, cursor.node);
  if (node === null) return { current: { done: 0, total: 0 }, parent: { done: 0, total: 0 } };
  const path = pathTo(state.tree.root, cursor.node);
  const parent = path.length > 1 ? path[path.length - 2] : null;
  return {
    current: childProgress(node),
    parent: parent === null ? { done: 0, total: 0 } : childProgress(parent),
  };
}
