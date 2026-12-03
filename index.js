import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { defineTool } from '@deepseek-ai/dsh-tools';

import { listBookTrees, loadBookRoot, loadBookTree } from './lib/book.js';
import { loadConfig } from './lib/config.js';
import { normalizeLang, resolveName, resolveText, resolveTitle } from './lib/i18n.js';
import {
  activeCursor,
  assertUniqueIds,
  completeNode,
  ensureState,
  findNode,
  gotoNode,
  hasSnapshot,
  inheritState,
  insertNode,
  pathTo,
  peekState,
  refreshFromBook,
  resetState,
  saveState,
  walk,
} from './lib/state.js';
import { computeNext, progressFor } from './lib/next.js';
import { renderFullTree, renderView } from './lib/view.js';

export const name = 'dsh-tree-plan';
export const inject = ['tools'];

const PROTOCOL = `## Tree-plan

**First action: call plan_status before doing anything else.**

This session is driven by a tree-shaped execution plan: the root tree is loaded from the tree book at session start; each node carries guidance text and may carry child steps or subtrees. The agent marks a node complete with a tool and the cursor advances. The plan is session state. A per-session snapshot is kept only so a reload/crash of the same session does not lose the cursor and done marks; it is not a document, and it is never merged across sessions.

Tools (read the view returned by plan_status before each step):
- plan_status: show the window around the cursor: titles of the path to the cursor, completed past siblings as titles only, the current step's full guidance, then the steps ahead (remaining leaves of the current subtree first, later siblings after that) with guidance text within a budget. Call it at session start, after moving the cursor, and after completing nodes.
- plan_complete: mark the node under the active cursor complete; batch mode nodes: [id1, id2, ...] completes a chain in order (leaf → parent), each step must be the current cursor node; the whole batch is saved or nothing is. A node with children requires all children done and the node expanded. After completion the cursor advances to the next sibling, or up to the parent if there is none; it never crosses into another task subtree.
- plan_goto <node>: move the active cursor to a node without changing completion state (parallel branches, review).
- plan_cursor: manage cursors — new (create shelved), delete (deleting all is allowed but warned), activate (only one active at a time), shelve (park the active cursor).
- plan_load <tree> [parent]: load a reusable tree from the book under a parent (default: active cursor node); the loaded subtree root becomes a task boundary and the cursor does not enter it automatically.
- plan_inherit <source-session-id> [force]: copy another session's last saved plan (fork/branch aid). The host does not expose the fork parent id, so pass it explicitly. Refused if the current plan already has done nodes unless force:true.

Rules: node ids are the bracketed strings in the view (titles may repeat; tools only accept ids); do not skip steps; expand children before completing their parent; use batch completion to save rounds; if the goal is unclear, ask the user one concrete question.`;


function textResult(value) {
  return [{ type: 'text', text: JSON.stringify(value) }];
}

function objectOutput(properties) {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties,
    },
    render: (_args, value) => textResult(value),
  };
}

const output = objectOutput({
  ok: { type: 'boolean', required: true },
  message: { type: 'string', required: true },
  view: { type: 'string' },
  next: {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: { type: 'string', required: true },
      node: { type: 'string' },
      hint: { type: 'string', required: true },
    },
  },
  progress: {
    type: 'object',
    additionalProperties: false,
    properties: {
      current: { type: 'object', additionalProperties: false, properties: { done: { type: 'number' }, total: { type: 'number' } } },
      parent: { type: 'object', additionalProperties: false, properties: { done: { type: 'number' }, total: { type: 'number' } } },
    },
  },
});

function sessionIdOf(exec) {
  return exec?.agent?.session?.header?.id ?? 'unknown-session';
}

/** Message ids carried by session events (fork prefixes keep the parent's ids). */
const SESSIONS = new WeakMap();

function messageIdOf(event) {
  if (!event || typeof event.type !== 'string') return null;
  const data = event.data;
  if (event.type === 'user/message' && typeof data?.id === 'string') return data.id;
  if ((event.type === 'assistant/message' || event.type === 'system/message')
    && typeof data?.message?.id === 'string') return data.message.id;
  return null;
}

function readMessageIds(session, from, to) {
  const ids = [];
  for (const event of session.snapshotEvents(from, to)) {
    const id = messageIdOf(event);
    if (id !== null) ids.push(id);
  }
  return ids;
}

/** Fingerprint = the last few message ids of this session, saved with the snapshot. */
function fingerprintOf(session) {
  const from = Math.max(0, session.seq - 200);
  return {
    ids: readMessageIds(session, from, session.seq).slice(-5),
    seq: session.seq,
    cwd: session.header?.cwd,
  };
}

function saveWithFingerprint(state) {
  const session = SESSIONS.get(state);
  if (session && typeof session.snapshotEvents === 'function') {
    try {
      saveState(state, fingerprintOf(session));
      return;
    } catch {
      // fall through to a plain snapshot
    }
  }
  saveState(state);
}

function open(exec) {
  const sessionId = sessionIdOf(exec);
  const session = exec?.agent?.session;
  const header = session?.header;
  const state = ensureState(sessionId, loadBookRoot, loadBookTree, {
    isSeeded: header?.isSeeded === true,
    cwd: header?.cwd,
    readInheritedIds: header?.isSeeded === true && session
      ? () => readMessageIds(session, 0, session.inheritedEventCount)
      : undefined,
  });
  SESSIONS.set(state, session ?? null);
  return { sessionId, state, config: loadConfig() };
}

function fail(state, error, config = loadConfig()) {
  saveWithFingerprint(state);
  return withHint({
    ok: false,
    message: `失败：${error instanceof Error ? error.message : String(error)}`,
    view: renderView(state, { budget: config.viewBudget, lang: config.agentLang }),
    progress: progressFor(state),
  }, state, config);
}

function ok(state, message, config = loadConfig()) {
  saveWithFingerprint(state);
  return withHint({
    ok: true,
    message,
    view: renderView(state, { budget: config.viewBudget, lang: config.agentLang }),
    progress: progressFor(state),
  }, state, config);
}

/**
 * The "what to do next" hint is optional (DSH_TREE_NEXT_HINT=1, default off):
 * the tree is meant to give the agent freedom, and a directive hint can be a
 * distraction. Progress counters are always included.
 */
function withHint(payload, state, config) {
  if (config.nextHint) payload.next = computeNext(state);
  return payload;
}

function summary(state) {
  const cursor = activeCursor(state);
  const node = cursor === null ? null : findNode(state.tree.root, cursor.node);
  return { cursor, node };
}

export function apply(ctx) {
  // One-time, event-time reminder: a session with no plan (and no saved snapshot)
  // gets a single nudge to call plan_status. The static protocol states the rule;
  // this makes the first action happen without relying on model discipline.
  const nudged = new Set();
  if (typeof ctx.on === 'function') {
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next();
      if (decision.kind !== 'enter') return decision;
      try {
        const sessionId = payload?.agent?.session?.header?.id;
        if (typeof sessionId !== 'string' || sessionId === '') return decision;
        if (peekState(sessionId) !== undefined) return decision;
        if (hasSnapshot(sessionId)) return decision;
        if (nudged.has(sessionId)) return decision;
        nudged.add(sessionId);
        const text = 'Tree plan: this session has no plan yet. Call plan_status before acting; its view gives the current step, what done means, and the next step.';
        return {
          kind: 'enter',
          messages: [
            ...decision.messages,
            createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'tree-plan-nudge' } }),
          ],
        };
      } catch {
        return decision;
      }
    });
  }

  ctx.inject(['systemPrompt'], (sp) => {
    const prompt = sp.systemPrompt;
    if (typeof prompt?.section === 'function' && typeof prompt.getSectionOrder === 'function') {
      prompt.section({
        name: 'tree-plan:protocol',
        order: prompt.getSectionOrder('HARNESS_IDENTITY') + 1,
        text: PROTOCOL,
        interpolate: false,
      });
    }
  });

  ctx.inject(['webServer'], (web) => {
    const server = web.webServer;
    if (server === undefined || typeof server.register !== 'function') return;
    web.effect(() => server.register({
      kind: 'exact',
      path: '/tree-plan/state',
      handler: (req, res) => {
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
        };
        if (req.method === 'POST') {
          let session = '';
          try {
            const url = new URL(String(req.url), 'http://localhost');
            session = url.searchParams.get('session') ?? '';
            if (url.searchParams.get('action') !== 'refresh') return send(400, { ok: false, code: 'bad-action' });
          } catch {
            return send(400, { ok: false, code: 'bad-request' });
          }
          const state = peekState(session);
          if (state === null) return send(404, { ok: false, code: 'no-plan' });
          const updated = refreshFromBook(state, loadBookTree);
          saveWithFingerprint(state);
          return send(200, { ok: true, updated, rev: state.rev });
        }
        if (req.method !== 'GET') return send(405, { ok: false, code: 'method-not-allowed' });
        let session = '';
        let langParam = '';
        try {
          const url = new URL(String(req.url), 'http://localhost');
          session = url.searchParams.get('session') ?? '';
          langParam = url.searchParams.get('lang') ?? '';
        } catch {
          session = '';
        }
        const state = peekState(session);
        if (state === null) {
          return send(404, { ok: false, code: 'no-plan', message: 'No plan for this session yet. Call plan_status first.' });
        }
        const config = loadConfig();
        const viewLang = normalizeLang(langParam, config.userLang);
        const cursors = state.cursors.map((cursor) => {
          const node = findNode(state.tree.root, cursor.node);
          return {
            id: cursor.id,
            node: cursor.node,
            title: node === null ? null : resolveTitle(node, viewLang),
            done: node?.done ?? false,
            status: cursor.status,
            path: pathTo(state.tree.root, cursor.node).map((item) => resolveTitle(item, viewLang)),
            text: node === null ? '' : resolveText(node, viewLang),
          };
        });
        const view = renderView(state, { budget: config.viewBudget, lang: config.agentLang });
        const fullView = renderFullTree(state, { lang: viewLang });
        const treeText = renderFullTree(state, { lang: viewLang });
        send(200, {
          ok: true,
          session,
          rev: state.rev,
          tree: state.tree.id,
          treeName: resolveName(state.tree, viewLang),
          active: state.active,
          lang: viewLang,
          agentLang: config.agentLang,
          userLang: config.userLang,
          protocol: PROTOCOL,
          chars: { protocol: PROTOCOL.length, view: view.length, full: fullView.length },
          view,
          fullView,
          treeText,
          cursors,
          ...(config.nextHint ? { next: computeNext(state) } : {}),
          progress: progressFor(state),
          books: listBookTrees(),
        });
      },
    }), 'tree-plan: GET /tree-plan/state');
  });

  ctx.tools.register(defineTool({
    name: 'plan_status',
    description: 'Show the window around the active cursor: path titles, past sibling titles, the current step text, and the upcoming steps (remaining leaves first, then later siblings) with guidance within a budget. Call at session start, after cursor moves, and after completing nodes.',
    parameters: {},
    output,
    execute: async (_args, exec) => {
      const { state, config } = open(exec);
      const { cursor, node } = summary(state);
      const trees = listBookTrees();
      const hint = trees.length > 0 ? `Loadable book trees: ${trees.join(', ')}` : 'The book has no trees yet';
      if (cursor === null) return ok(state, `No active cursor; use plan_cursor action=activate. ${hint}`);
      return ok(state, `Active cursor ${cursor.id} @ ${resolveTitle(node, config.agentLang) || cursor.node}. ${hint}`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_complete',
    description: 'Mark the node under the active cursor complete (single node or a batch). Batch nodes complete in order (leaf → parent); each must be the current cursor node; the batch is saved entirely or not at all. A node with children requires all children done and the node expanded. The cursor then advances to the next sibling, or to the parent if none; it never crosses into another task subtree.',
    parameters: {
      node: { type: 'string', description: 'Single-node mode: node id to complete; omit for the active cursor node.' },
      nodes: { type: 'array', items: { type: 'string' }, description: 'Batch mode: node ids in order (leaf → parent); if any step fails nothing is saved.' },
    },
    output,
    execute: async (args, exec) => {
      const { state, config: cfg } = open(exec);
      const { cursor, node } = summary(state);
      if (cursor === null) return fail(state, 'No active cursor; use plan_cursor action=new/activate first');
      const batch = Array.isArray(args.nodes) && args.nodes.length > 0 ? args.nodes : null;
      if (batch === null) {
        const target = args.node ?? cursor.node;
        let result;
        try {
          result = completeNode(state, target, { allowUnexpanded: cfg.allowCompleteUnexpanded });
        } catch (error) {
          return fail(state, error, cfg);
        }
        if (result.stopped) {
          const landed = findNode(state.tree.root, result.at);
          if (result.reason === 'parent') {
            return ok(state, `Completed "${resolveTitle(node, cfg.agentLang) || target}"; cursor rose to parent "${resolveTitle(landed, cfg.agentLang) || result.at}" — complete the parent to continue`);
          }
          if (result.reason === 'boundary') {
            return ok(state, `Completed "${resolveTitle(node, cfg.agentLang) || target}"; task boundary reached — stopped here (no crossing)`);
          }
          return ok(state, `Completed "${resolveTitle(node, cfg.agentLang) || target}"; stopped at the root`);
        }
        const next = findNode(state.tree.root, result.at);
        return ok(state, `Completed "${resolveTitle(node, cfg.agentLang) || target}"; cursor advanced to "${resolveTitle(next, cfg.agentLang) || result.at}"`);
      }
      const snapshot = structuredClone(state);
      const done = [];
      let result = null;
      try {
        for (const target of batch) {
          const at = activeCursor(state);
          if (at === null) throw new Error('No active cursor');
          if (at.node !== target) {
            throw new Error(`Batch step ${done.length + 1}: node ${target} is not the current cursor node (current ${at.node}); order must be leaf → parent`);
          }
          result = completeNode(state, target, { allowUnexpanded: cfg.allowCompleteUnexpanded });
          done.push(target);
          if (result.stopped && result.reason !== 'parent') break;
          if (result.stopped) {
            const at = activeCursor(state);
            if (at === null || at.node !== result.at) break;
          }
        }
      } catch (error) {
        state.tree = snapshot.tree;
        state.cursors = snapshot.cursors;
        state.active = snapshot.active;
        state.rev = snapshot.rev;
        state.history = snapshot.history;
        return fail(state, `Batch completion aborted (rolled back, nothing saved): ${error instanceof Error ? error.message : String(error)}`);
      }
      const stopped = result !== null && result.stopped;
      const label = done.length === 1 ? `"${resolveTitle(node, cfg.agentLang) || done[0]}"` : `${done.length} nodes`;
      if (stopped) {
        if (result.reason === 'parent') {
          const landed = findNode(state.tree.root, result.at);
          return ok(state, `Completed ${label}; cursor rose to parent "${resolveTitle(landed, cfg.agentLang) || result.at}"`);
        }
        return ok(state, `Completed ${label}; task boundary reached — stopped here`);
      }
      const next = result === null ? null : findNode(state.tree.root, result.at);
      return ok(state, `Completed ${label}; cursor advanced to "${resolveTitle(next, cfg.agentLang) || result?.at}"`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_goto',
    description: 'Move the active cursor to a node without changing completion state.',
    parameters: {
      node: { type: 'string', required: true, description: 'Target node id.' },
    },
    output,
    execute: async (args, exec) => {
      const { state, config } = open(exec);
      try {
        gotoNode(state, args.node);
      } catch (error) {
        return fail(state, error);
      }
      const node = findNode(state.tree.root, args.node);
      return ok(state, `Cursor moved to "${resolveTitle(node, config.agentLang) || args.node}"`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_cursor',
    description: 'Manage cursors: new (create shelved), delete, activate (only one active at a time), shelve the active cursor.',
    parameters: {
      action: { type: 'string', required: true, enum: ['new', 'delete', 'activate', 'shelve'], description: 'Action.' },
      cursor: { type: 'string', description: 'Target cursor id; omit for the active cursor on delete/activate/shelve.' },
      node: { type: 'string', description: 'Node id for new; defaults to the active cursor node or the root.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const active = activeCursor(state);
      if (args.action === 'new') {
        const nodeId = args.node ?? active?.node ?? state.tree.root.id;
        if (findNode(state.tree.root, nodeId) === null) return fail(state, `Node not found: ${nodeId}`);
        const id = `c${state.cursors.length + 1}`;
        state.cursors.push({ id, node: nodeId, expanded: [nodeId], status: 'shelved' });
        if (state.active === null) state.active = id;
        return ok(state, `Created cursor ${id} (shelved)`);
      }
      if (args.action === 'delete') {
        const target = args.cursor ?? state.active;
        if (target === null) return fail(state, 'No cursor to delete');
        state.cursors = state.cursors.filter((cursor) => cursor.id !== target);
        if (state.active === target) state.active = state.cursors[0]?.id ?? null;
        if (state.cursors.length === 0) return { ok: true, message: 'Deleted the last cursor; there is no active cursor now', view: renderView(state) };
        return ok(state, `Deleted cursor ${target}`);
      }
      if (args.action === 'activate') {
        const target = args.cursor ?? state.active;
        const found = state.cursors.find((cursor) => cursor.id === target);
        if (found === undefined) return fail(state, `Cursor not found: ${target}`);
        for (const cursor of state.cursors) cursor.status = 'shelved';
        found.status = 'active';
        state.active = found.id;
        return ok(state, `Active cursor: ${found.id}`);
      }
      if (args.action === 'shelve') {
        const target = args.cursor ?? state.active;
        const found = state.cursors.find((cursor) => cursor.id === target);
        if (found === undefined) return fail(state, `Cursor not found: ${target}`);
        if (found.status !== 'active') return fail(state, `Cursor ${target} is not the active cursor`);
        found.status = 'shelved';
        state.active = null;
        return ok(state, `Shelved cursor ${target}`);
      }
      return fail(state, `Unknown action: ${args.action}`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_refresh',
    description: 'Re-read title/text for every node of this session tree from its book source, keeping structure, done marks and cursors. Use after the book was corrected so the session copy is updated instead of showing stale guidance.',
    parameters: {},
    output,
    execute: async (_args, exec) => {
      const { state, config } = open(exec);
      const updated = refreshFromBook(state, loadBookTree);
      return ok(state, `Refreshed ${updated} node(s) from the book.`, config);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_reset',
    description: 'Discard this session plan (memory and its recovery snapshot) and rebuild the root plan from the book.',
    parameters: {},
    output,
    execute: async (_args, exec) => {
      const sessionId = sessionIdOf(exec);
      const archived = resetState(sessionId);
      const state = ensureState(sessionId, loadBookRoot, loadBookTree);
      const suffix = archived === null ? '' : ` Previous snapshot kept at ${archived}.`;
      return ok(state, `Plan reset: rebuilt the root plan from the book.${suffix}`, loadConfig());
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_inherit',
    description: 'Copy the last saved plan from another session into this one (fork/branch aid). The source session id is explicit; the host does not expose the parent id. Seeded (forked) sessions auto-inherit at startup when the inherited prefix contains a saved plan message-id fingerprint (no time window; if the deprecated event read is unavailable, no automatic inherit). Refused when the current plan already has done nodes unless force:true.',
    parameters: {
      source: { type: 'string', required: true, description: 'Source session id to copy the saved plan from.' },
      force: { type: 'boolean', description: 'Replace the current plan even if it already has done nodes.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const result = inheritState(state.session, args.source, {
        force: args.force === true,
        loadBookTree,
      });
      if (result.error !== undefined) return fail(state, result.error);
      return ok(result.state, `Inherited the plan from ${args.source}.`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_load',
    description: 'Load a reusable tree from the book (~/.dsh/tree-book) under a node (default: active cursor node). The loaded root becomes a task boundary; the cursor does not enter automatically.',
    parameters: {
      tree: { type: 'string', required: true, description: 'Book tree id, e.g. software-build.' },
      parent: { type: 'string', description: 'Parent node id; defaults to the active cursor node.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const active = activeCursor(state);
      const parentId = args.parent ?? active?.node;
      if (parentId === undefined) return fail(state, 'No active cursor and no parent given');
      let book;
      try {
        book = loadBookTree(args.tree);
      } catch (error) {
        return fail(state, error instanceof Error ? error.message : String(error));
      }
      if (book === null) {
        const trees = listBookTrees();
        return fail(state, `No tree "${args.tree}" in the book. Loadable: ${trees.length > 0 ? trees.join(', ') : '(none)'}`);
      }
      try {
        assertUniqueIds(book.root);
      } catch (error) {
        return fail(state, `Tree "${args.tree}" is invalid: ${error instanceof Error ? error.message : String(error)}`);
      }
      const parent = findNode(state.tree.root, parentId);
      if (parent === null) return fail(state, `Parent node not found: ${parentId}`);
      let already = false;
      walk(state.tree.root, (node) => {
        if (node.id.startsWith(`${args.tree}:`)) already = true;
      });
      if (already) return fail(state, `Tree "${args.tree}" was already loaded in this session`);
      const clone = cloneLoadedTree(book, args.tree);
      insertNode(state.tree.root, parentId, clone);
      return ok(state, `Loaded "${book.name ?? args.tree}" under "${parent.title}"`);
    },
  }));
}

function cloneLoadedTree(book, treeId) {
  const clone = (node) => {
    const copy = {
      id: `${treeId}:${node.id}`,
      title: node.title,
      text: node.text ?? '',
      done: false,
    };
    if (Array.isArray(node.children) && node.children.length > 0) {
      copy.children = node.children.map(clone);
    }
    return copy;
  };
  const root = clone(book.root);
  root.boundary = true;
  return root;
}
