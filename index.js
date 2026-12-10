import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { defineTool } from '@deepseek-ai/dsh-tools';

import { bookCatalog, bookFingerprint, listBookTrees, loadBookRoot, loadBookTree, loadStats, saveStats } from './lib/book.js';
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
  readSnapshot,
  toDomainTree,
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
import { renderCockpit, renderFullTree, renderView } from './lib/view.js';
import { evaluatePoint, makeAnchor, updateDifficulty, usageTotal } from './lib/hooks.js';
import { configureStorage, dbSizeBytes, getStorage } from './lib/storage.js';

let STORAGE_NOTICE = null;

export const name = 'dsh-tree-plan';
export const inject = ['tools'];

const PROTOCOL = `## Tree-plan

This session is driven by a tree-shaped execution plan: the root tree is loaded from the tree book at session start; each node carries guidance text and may carry child steps or subtrees. The agent marks a node complete with a tool and the cursor advances. The plan is session state. A per-session snapshot is kept only so a reload/crash of the same session does not lose the cursor and done marks; it is not a document, and it is never merged across sessions.

Tools (read the view returned by plan_status before each step):
- plan_status: show the window around the active cursor: titles of the path to the cursor, completed past siblings as titles only, the current step's full guidance, then the steps ahead (remaining leaves of the current subtree first, later siblings after that) with guidance text within a budget. When more than one cursor exists, a cockpit (one title line per cursor) is appended. Call it at session start, after moving the cursor, and after completing nodes.
- plan_complete: mark the node under the active cursor complete; batch mode nodes: [id1, id2, ...] completes a chain in order (leaf → parent), each step must be the current cursor node; the whole batch is saved or nothing is. A node with children requires that each child's text has been read at least once (expanded in any cursor) and that the node itself is expanded; the children do not need to be done. After completion the cursor advances to the next sibling, or up to the parent if there is none; it never crosses into another task subtree.
- plan_goto <node>: move the active cursor to a node without changing completion state (parallel branches, review).
- plan_cursor: manage cursors — new (create shelved), delete (deleting all is allowed but warned), activate (only one active at a time), shelve (park the active cursor).
- plan_load <tree> [parent]: load a reusable tree from the book under a parent (default: active cursor node); the loaded subtree root becomes a task boundary and the cursor does not enter it automatically.
- plan_books [tree]: list books compactly (id, title, one-line trigger), or inspect one book (trigger + top-level sections). Call it when a task starts; if a trigger matches, plan_load that book; if none matches, the flat root is fine.
- plan_inherit <source-session-id> [force]: copy another session's last saved plan (fork/branch aid). The host does not expose the fork parent id, so pass it explicitly. Refused if the current plan already has done nodes unless force:true.
- plan_domain_save <id> [scope] [name]: store a de-project-ized copy of the current plan as a domain tree (candidate pool); every node carries provenance (this session is the source). Needs SQLite storage.
- plan_domain_load <id> [parent]: load a saved domain tree under a node; the loaded root is a task boundary.
- plan_promote <decision> <domain-tree> <domain-node> <global-tree> <global-node> --evidence <text>: record a merge/reject decision for a domain node (audit edge; the global book itself is edited by hand and committed).

Rules: node ids are the bracketed strings in the view (titles may repeat; tools only accept ids); do not skip steps; read each child's text before completing its parent (done marks are not required for that); use batch completion to save rounds; if the goal is unclear, ask the user one concrete question.`;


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

const TOKENS = new Map();
/** Sessions that used at least one plan tool (session-start reminder suppression). */
const USED = new Set();
/** Per-session step counter for the session-start reminder. */
const SESSION_STEPS = new Map();
const USAGE = new Map(); // sessionId -> { turn, missed, reminded }
const PLAN_LAST = new Map(); // sessionId -> timestamp of the last plan tool call
const START_REV = new WeakMap();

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
  START_REV.set(state, state.rev);
  if (state.hook === undefined || state.hook === null || typeof state.hook !== 'object') state.hook = {};
  if (typeof state.hook.bookHash !== 'string') state.hook.bookHash = bookFingerprint();
  return { sessionId, state, config: loadConfig() };
}

function fail(state, error, config = loadConfig()) {
  USED.add(state.session);
  notePlanUse(state.session);
  afterWrite(state, config);
  saveWithFingerprint(state);
  return withHint({
    ok: false,
    message: `失败：${error instanceof Error ? error.message : String(error)}`,
    view: renderView(state, { budget: config.viewBudget, lang: config.agentLang }),
    progress: progressFor(state),
  }, state, config);
}

function ok(state, message, config = loadConfig(), viewOverride = null) {
  USED.add(state.session);
  notePlanUse(state.session);
  afterWrite(state, config);
  saveWithFingerprint(state);
  return withHint({
    ok: true,
    message,
    view: viewOverride ?? renderView(state, { budget: config.viewBudget, lang: config.agentLang }),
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


/** Any plan tool call resets the "you have not touched the tree" counter. */
function notePlanUse(sessionId) {
  PLAN_LAST.set(sessionId, Date.now());
  const previous = USAGE.get(sessionId);
  USAGE.set(sessionId, { turn: previous?.turn ?? 0, missed: 0, reminded: false });
}

/** Tokens billed in this session so far (accumulated from assistant usage). */
function tokensOf(sessionId) {
  return TOKENS.get(sessionId) ?? 0;
}

/** Expected tokens for the currently expanded nodes, from the book sidecar. */
function expandedMean(state, config, statsCache = new Map()) {
  const collect = [];
  renderView(state, { budget: config.viewBudget, lang: config.agentLang, collect });
  let sum = 0;
  for (const id of new Set(collect)) {
    const node = findNode(state.tree.root, id);
    if (node === undefined || node === null) continue;
    const tree = node.src?.tree ?? state.tree.id;
    if (!bookStats(tree)) continue;
    const key = node.src?.node ?? id;
    if (!statsCache.has(tree)) statsCache.set(tree, loadStats(tree));
    const mean = statsCache.get(tree)?.[key]?.mean_tokens;
    if (typeof mean === 'number' && Number.isFinite(mean) && mean > 0) sum += mean;
  }
  return sum;
}

/**
 * Re-anchor after a plan write: compare what the last stretch spent with what
 * the expanded steps expected, update the session-local difficulty, and start
 * a new stretch. Reminder only; never blocks.
 */
function refreshAnchor(state, config) {
  const k = Number.isFinite(state.difficulty?.k) && state.difficulty.k > 0 ? state.difficulty.k : 1;
  const mean = expandedMean(state, config);
  const expected = mean > 0 ? mean * k : 0;
  const tokens = tokensOf(state.session);
  if (state.anchor !== null && state.anchor !== undefined && Number.isFinite(state.anchor.tokens) && state.anchor.expected > 0) {
    const spent = tokens - state.anchor.tokens;
    if (spent > 200) {
      const ratio = spent / state.anchor.expected;
      if (Number.isFinite(ratio) && ratio > 0) state.difficulty = { k: updateDifficulty(k, ratio) };
    }
  }
  state.anchor = makeAnchor({ tokens, expected, now: Date.now() });
}

/** Attribute the tokens spent since the anchor to the nodes just completed. */
function attributeComplete(state, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const anchor = state.anchor;
  if (anchor === null || anchor === undefined || !Number.isFinite(anchor.tokens)) return;
  const spent = Math.max(0, tokensOf(state.session) - anchor.tokens);
  if (spent <= 0) return;
  const per = spent / ids.length;
  if (!Array.isArray(state.attrib)) state.attrib = [];
  const pending = new Map();
  for (const id of ids) {
    const node = findNode(state.tree.root, id);
    if (node === undefined || node === null) continue;
    const tree = node.src?.tree ?? state.tree.id;
    const key = node.src?.node ?? id;
    state.attrib.push({ node: id, tree, key, tokens: Math.round(per), at: Date.now() });
    if (state.attrib.length > 20) state.attrib.shift();
    if (!bookStats(tree)) continue;
    const stats = pending.get(tree) ?? loadStats(tree);
    const prev = stats[key] ?? { samples: 0, mean_tokens: 0 };
    const samples = (Number(prev.samples) || 0) + 1;
    const mean = (Number(prev.mean_tokens) || 0) + (per - (Number(prev.mean_tokens) || 0)) / samples;
    stats[key] = { ...prev, samples, mean_tokens: Math.round(mean) };
    pending.set(tree, stats);
  }
  for (const [tree, stats] of pending) saveStats(tree, stats);
}

/** Remove the last `count` recorded attributions for one node and undo their means. */
function voidAttributions(state, nodeId, count) {
  if (!Array.isArray(state.attrib)) return { removed: 0, tokens: 0 };
  const removed = [];
  for (let i = state.attrib.length - 1; i >= 0 && removed.length < count; i -= 1) {
    if (state.attrib[i].node === nodeId) removed.push(...state.attrib.splice(i, 1));
  }
  if (removed.length === 0) return { removed: 0, tokens: 0 };
  const perTree = new Map();
  for (const entry of removed) {
    const list = perTree.get(entry.tree) ?? [];
    list.push(entry);
    perTree.set(entry.tree, list);
  }
  for (const [tree, entries] of perTree) {
    const stats = loadStats(tree);
    for (const entry of entries) {
      const prev = stats[entry.key];
      if (prev === undefined || prev === null || !(prev.samples > 0)) continue;
      const n = prev.samples;
      const mean = n > 1 ? Math.max(0, (prev.mean_tokens * n - entry.tokens) / (n - 1)) : 0;
      stats[entry.key] = { ...prev, samples: n - 1, mean_tokens: Math.round(mean) };
    }
    saveStats(tree, stats);
  }
  return { removed: removed.length, tokens: removed.reduce((sum, entry) => sum + entry.tokens, 0) };
}

/** Called by tools after a real state write (rev changed); no-op otherwise. */
function afterWrite(state, config) {
  if (state.rev === START_REV.get(state)) return;
  refreshAnchor(state, config);
  START_REV.set(state, state.rev);
}

export function apply(ctx) {
  const cfg = loadConfig();
  const storage = configureStorage(cfg.storage === 'json' ? null : cfg.dbPath);
  if (storage.error !== undefined) {
    STORAGE_NOTICE = storage.quarantined !== undefined
      ? `SQLite database was corrupt; moved to ${storage.quarantined} and JSON snapshots are in use.`
      : `SQLite storage unavailable (${storage.error}); JSON snapshots are in use.`;
    console.warn(`[tree-plan] ${STORAGE_NOTICE}`);
  } else {
    STORAGE_NOTICE = null;
  }
  // Session-start reminder: if the agent has spent the first steps without
  // calling any plan tool (fresh session, fork, reload), inject one short
  // message. Behaviour-based, so fresh and forked sessions behave the same.
  if (typeof ctx.on === 'function') {
    ctx.on('session/event', (session, event) => {
      try {
        if (event === null || typeof event !== 'object' || event.type !== 'assistant/message') return;
        const usage = event.usage ?? event.data?.usage;
        if (usage === null || usage === undefined) return;
        const id = session?.id ?? session?.header?.id;
        if (typeof id !== 'string' || id === '') return;
        const total = usageTotal(usage);
        if (total !== null) TOKENS.set(id, (TOKENS.get(id) ?? 0) + total);
      } catch {
        // Token accounting must never break a turn.
      }
    });
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next();
      if (decision.kind !== 'enter') return decision;
      try {
        const sessionId = payload?.agent?.session?.header?.id;
        if (typeof sessionId !== 'string' || sessionId === '') return decision;
        const config = loadConfig();
        const turn = Number.isFinite(payload?.turn) ? payload.turn : 0;
        const usage = USAGE.get(sessionId) ?? { turn: -1, missed: 0, reminded: false };
        if (turn > usage.turn) {
          usage.turn = turn;
          usage.missed += 1;
        }
        USAGE.set(sessionId, usage);
        if (!usage.reminded && usage.missed >= config.usageWarnTurns) {
          usage.reminded = true;
          USAGE.set(sessionId, usage);
          const text = `Tree plan tip: ${usage.missed} turns without using a plan tool. If you are following the tree, call plan_status first; if you are not using the tree, ignore this hint.`;
          return {
            kind: 'enter',
            messages: [
              ...decision.messages,
              createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'tree-plan-start' } }),
            ],
          };
        }
        const state = peekState(sessionId) ?? readSnapshot(sessionId) ?? undefined;
        if (state === undefined) return decision;
        if (!config.hooksEnabled) return decision;
        const now = Date.now();
        if (state.hook === undefined || state.hook === null || typeof state.hook !== 'object') state.hook = {};
        const changed = state.hook.bookHash !== bookFingerprint();
        const notices = evaluatePoint('step', {
          state,
          config,
          now,
          step: payload?.step ?? 0,
          tokens: tokensOf(sessionId),
          bookChanged: changed,
          dbBytes: dbSizeBytes(),
        });
        state.hook.bookHash = bookFingerprint();
        if (notices.length === 0) {
          saveState(state);
          return decision;
        }
        const text = notices.map((notice) => `[tree-plan] ${notice.text}`).join('\n\n');
        saveState(state);
        return {
          kind: 'enter',
          messages: [
            ...decision.messages,
            createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'tree-plan-hook', form: 'notice' } }),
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
          const state = peekState(session) ?? readSnapshot(session);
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
        const state = peekState(session) ?? readSnapshot(session);
        if (state === null) {
          return send(404, { ok: false, code: 'no-plan', message: 'No plan for this session yet.' });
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
      const window = renderView(state, { budget: config.viewBudget, lang: config.agentLang });
      const view = state.cursors.length > 1
        ? `${window}\n\n${renderCockpit(state, { lang: config.agentLang })}`
        : window;
      const storageNote = STORAGE_NOTICE === null ? '' : ` [storage] ${STORAGE_NOTICE}`;
      return ok(state, `Active cursor ${cursor.id} @ ${resolveTitle(node, config.agentLang) || cursor.node}. ${hint}${storageNote}`, config, view);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_complete',
    description: 'Mark the node under the active cursor complete (single node or a batch). Batch nodes complete in order (leaf → parent); each must be the current cursor node; the batch is saved entirely or not at all. A node with children requires each child’s text to have been read at least once and the node to be expanded; children need not be done. The cursor then advances to the next sibling, or to the parent if none; it never crosses into another task subtree.',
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
        attributeComplete(state, [target]);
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
      attributeComplete(state, done);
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
        if (state.cursors.length === 0) {
          const line = 'Deleted the last cursor; there is no active cursor now. Use plan_cursor action=new to start one.';
          return { ok: true, message: line, view: line, progress: progressFor(state) };
        }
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
        const line = `Cursor ${target} shelved; no active cursor. Use plan_cursor action=activate <id> to continue.`;
        return ok(state, line, undefined, line);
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
    name: 'plan_stats_void',
    description: 'Declare a recent stretch of token usage void (for example you switched to a parallel task without moving the cursor). Resets the pending stretch so it is not attributed, and with node+count also removes the last recorded samples for that node. Writes an audit row; never edits raw numbers.',
    parameters: {
      node: { type: 'string', description: 'Node whose last recorded samples should be voided (optional).' },
      count: { type: 'number', description: 'How many recent samples to void for that node (default 1, max 20).' },
      reason: { type: 'string', required: true, description: 'Why this stretch does not belong to the current node.' },
    },
    output,
    execute: async (args, exec) => {
      const { state, config } = open(exec);
      const reason = String(args.reason ?? '').trim();
      if (reason === '') return fail(state, 'reason is required');
      if (args.node !== undefined) {
        const found = findNode(state.tree.root, String(args.node));
        if (found === null) return fail(state, `node not found: ${args.node}`);
      }
      const k = Number.isFinite(state.difficulty?.k) && state.difficulty.k > 0 ? state.difficulty.k : 1;
      const expected = Math.max(0, expandedMean(state, config)) * k;
      state.anchor = makeAnchor({ tokens: tokensOf(state.session), expected, now: Date.now() });
      const count = Math.max(1, Math.min(20, Number.isInteger(args.count) ? args.count : 1));
      const result = args.node === undefined ? { removed: 0, tokens: 0 } : voidAttributions(state, String(args.node), count);
      const store = getStorage();
      if (store !== null) {
        try {
          store.recordVoid({ session: state.session, node: args.node ?? null, samples: result.removed, tokens: result.tokens, reason, at: Date.now() });
        } catch {
          // audit is best-effort; the state change already happened
        }
      }
      saveWithFingerprint(state);
      return ok(state, `Declared the recent stretch void${result.removed > 0 ? ` (${result.removed} sample(s), ${result.tokens} tokens)` : ''}: ${reason}`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_domain_save',
    description: 'Store a de-project-ized copy of the current plan as a domain tree (the domain layer is the candidate pool). Requires SQLite storage; provenance records the source session and working directory.',
    parameters: {
      id: { type: 'string', required: true, description: 'Domain tree id, e.g. 04-vna.' },
      scope: { type: 'string', description: "session | project | person (default: project)." },
      name: { type: 'string', description: 'Human-readable name.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const store = getStorage();
      if (store === null) return fail(state, 'Domain storage needs SQLite; the plugin is running on the JSON fallback.');
      const scope = args.scope ?? 'project';
      let tree;
      try {
        tree = toDomainTree(state.tree);
      } catch (error) {
        return fail(state, error instanceof Error ? error.message : String(error));
      }
      try {
        store.saveDomainTree({
          id: args.id,
          scope,
          name: args.name ?? args.id,
          tree,
          provenance: { kind: 'session', session: state.session, cwd: state.cwd, at: Date.now(), evidence: ['plan_domain_save'] },
        });
      } catch (error) {
        return fail(state, error instanceof Error ? error.message : String(error));
      }
      return ok(state, `Saved domain tree "${args.id}" (scope ${scope}).`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_domain_load',
    description: 'Load a saved domain tree under a node (default: active cursor node). The loaded root becomes a task boundary; the cursor does not enter automatically.',
    parameters: {
      tree: { type: 'string', required: true, description: 'Domain tree id saved by plan_domain_save.' },
      parent: { type: 'string', description: 'Parent node id; defaults to the active cursor node.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const store = getStorage();
      if (store === null) return fail(state, 'Domain storage needs SQLite; the plugin is running on the JSON fallback.');
      const saved = store.loadDomainTree(args.tree);
      if (saved === null) return fail(state, `No domain tree "${args.tree}"`);
      const active = activeCursor(state);
      const parentId = args.parent ?? active?.node;
      if (parentId === undefined) return fail(state, 'No active cursor and no parent given');
      const parent = findNode(state.tree.root, parentId);
      if (parent === null) return fail(state, `Parent node not found: ${parentId}`);
      let already = false;
      walk(state.tree.root, (node) => {
        if (node.id.startsWith(`${args.tree}:`)) already = true;
      });
      if (already) return fail(state, `Domain tree "${args.tree}" was already loaded in this session`);
      try {
        const clone = cloneLoadedTree({ ...saved.tree, name: saved.name ?? args.tree }, args.tree);
        insertNode(state.tree.root, parentId, clone);
      } catch (error) {
        return fail(state, error instanceof Error ? error.message : String(error));
      }
      return ok(state, `Loaded domain tree "${saved.name ?? args.tree}" under "${parent.title}"`);
    },
  }));

  ctx.tools.register(defineTool({
    name: 'plan_promote',
    description: 'Record a distillation decision for one domain node: merge into a global node or reject. This writes the audit edge only; edit the global book by hand and commit it separately.',
    parameters: {
      decision: { type: 'string', required: true, description: 'merge | reject.' },
      domain_tree: { type: 'string', required: true },
      domain_node: { type: 'string', required: true },
      global_tree: { type: 'string', description: 'Global tree id (for merge).' },
      global_node: { type: 'string', description: 'Global node id (for merge).' },
      evidence: { type: 'string', required: true, description: 'Session/turn/evidence reference.' },
    },
    output,
    execute: async (args, exec) => {
      const { state } = open(exec);
      const store = getStorage();
      if (store === null) return fail(state, 'Domain storage needs SQLite; the plugin is running on the JSON fallback.');
      try {
        store.recordPromotion({
          domain_tree: args.domain_tree,
          domain_node: args.domain_node,
          global_tree: args.global_tree ?? null,
          global_node: args.global_node ?? null,
          decision: args.decision,
          evidence: args.evidence,
        });
      } catch (error) {
        return fail(state, error instanceof Error ? error.message : String(error));
      }
      return ok(state, `Recorded promotion: ${args.decision} ${args.domain_tree}:${args.domain_node}`);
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

  ctx.tools.register(defineTool({
    name: 'plan_books',
    description: 'List the books in the book (compact: id, title, one-line when-to-load trigger). Pass a tree id to inspect that book (title, trigger, top-level sections). Call when a task starts; if a trigger matches, plan_load that book; if none matches, the flat root is enough.',
    parameters: {
      tree: { type: 'string', description: 'Optional book tree id; returns that book\'s title, trigger and top-level sections.' },
    },
    output: objectOutput({
      ok: { type: 'boolean' },
      message: { type: 'string' },
      books: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tree: { type: 'string' },
            title: { type: 'string' },
            title_zh: { type: 'string' },
            trigger: { type: 'string' },
            trigger_zh: { type: 'string' },
          },
        },
      },
      tree: {
        type: 'object',
        additionalProperties: false,
        properties: {
          tree: { type: 'string' },
          title: { type: 'string' },
          trigger: { type: 'string' },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { id: { type: 'string' }, title: { type: 'string' } },
            },
          },
        },
      },
    }),
    execute: async (args) => {
      if (args.tree === undefined) return { ok: true, books: bookCatalog(80) };
      const book = loadBookTree(args.tree);
      if (book === null) return { ok: false, message: `No tree "${args.tree}" in the book; call plan_books without arguments to list them.` };
      const root = book.root ?? book;
      return {
        ok: true,
        tree: {
          tree: args.tree,
          title: typeof root.title === 'string' ? root.title : args.tree,
          trigger: typeof root.text === 'string' ? root.text.split('\n')[0] : '',
          sections: (Array.isArray(root.children) ? root.children : []).map((child) => ({ id: child.id, title: typeof child.title === 'string' ? child.title : child.id })),
        },
      };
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
