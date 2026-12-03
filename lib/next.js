import { activeCursor, findNode, pathTo } from './state.js';

export function childProgress(node) {
  const children = node?.children ?? [];
  const done = children.filter((child) => child.done === true).length;
  return { done, total: children.length };
}

function firstUndoneLeaf(node) {
  if (node === null || node === undefined || node.done === true) return null;
  const children = node.children ?? [];
  if (children.length === 0) return node;
  const child = children.find((item) => item.done !== true) ?? children[0];
  return firstUndoneLeaf(child) ?? node;
}

function nextUndoneSibling(path, index) {
  if (index === 0) return null;
  const parent = path[index - 1];
  const siblings = parent.children ?? [];
  const at = siblings.indexOf(path[index]);
  for (let i = at + 1; i < siblings.length; i += 1) {
    if (siblings[i].done !== true) return siblings[i];
  }
  return null;
}

export function computeNext(state) {
  const cursor = activeCursor(state);
  if (cursor === null) {
    return { action: 'activate', node: '', hint: 'No active cursor: plan_cursor action=new, or activate an existing one.' };
  }
  const node = findNode(state.tree.root, cursor.node);
  if (node === null) {
    return { action: 'goto', node: '', hint: `Cursor ${cursor.id} points at a missing node; plan_goto a valid node.` };
  }
  const path = pathTo(state.tree.root, cursor.node);
  if (node.done !== true) {
    const children = node.children ?? [];
    if (children.length > 0) {
      const undone = children.find((child) => child.done !== true);
      if (undone !== undefined) {
        const leaf = firstUndoneLeaf(undone);
        if (leaf !== null) {
          return {
            action: 'complete',
            node: leaf.id,
            hint: `Complete [${leaf.id}] under [${leaf === undone ? node.id : undone.id}]; then the other children, then [${node.id}].`,
          };
        }
        return { action: 'complete', node: undone.id, hint: `Complete [${undone.id}], then the other children, then [${node.id}].` };
      }
    }
    return { action: 'complete', node: node.id, hint: `Complete [${node.id}].` };
  }
  for (let i = path.length - 1; i >= 0; i -= 1) {
    const sibling = nextUndoneSibling(path, i);
    if (sibling !== null) {
      const leaf = firstUndoneLeaf(sibling) ?? sibling;
      return { action: 'goto', node: leaf.id, hint: `Current step is done; next undone step in this branch is [${leaf.id}] — plan_goto it.` };
    }
  }
  return { action: 'done', node: '', hint: 'All steps in this branch are done. Load a subtree or create a new cursor if the task continues.' };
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
