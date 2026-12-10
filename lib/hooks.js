// Built-in reminder hooks (R3): wording only, never blocking, no executables.
// A hook point is an event; the plugin evaluates in-process predicates there.
// Budget: since the last plan-state write, spend = tokens now - tokens at the
// write; expected = sum of mean_tokens of the nodes expanded in the window;
// difficulty is a session-scoped EWMA of observed / expected. Each predicate
// is evaluated once per step boundary and merged into one notice block.

export const DIFFICULTY_ALPHA = 0.1;
export const DIFFICULTY_MIN = 0.5;
export const DIFFICULTY_MAX = 3;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Tokens billed for one assistant message, or null when the provider omitted usage. */
export function usageTotal(usage) {
  if (usage === null || typeof usage !== 'object') return null;
  if (typeof usage.totalTokens === 'number' && Number.isFinite(usage.totalTokens) && usage.totalTokens >= 0) {
    return usage.totalTokens;
  }
  const parts = [usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens];
  let total = 0;
  let seen = false;
  for (const part of parts) {
    if (typeof part === 'number' && Number.isFinite(part) && part >= 0) {
      total += part;
      seen = true;
    }
  }
  return seen ? total : null;
}

/** EWMA with hard smoothing; task difficulty must not jump between rounds. */
export function updateDifficulty(previous, ratio, alpha = DIFFICULTY_ALPHA) {
  const base = typeof previous === 'number' && Number.isFinite(previous) && previous > 0 ? previous : 1;
  const sample = typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  return clamp((1 - alpha) * base + alpha * sample, DIFFICULTY_MIN, DIFFICULTY_MAX);
}

/** Compute the budget state for an anchor point. */
export function makeAnchor({ tokens, expected, now }) {
  return {
    tokens: typeof tokens === 'number' && Number.isFinite(tokens) ? tokens : null,
    expected: Number.isFinite(expected) && expected > 0 ? expected : 0,
    at: now,
  };
}


const HOOKS = [];
const POINTS = new Set(['step', 'tool']);

/** Register a hook on a point. A hook is {name, point, tier?, predicate(ctx), render(ctx)}. */
export function registerHook(hook) {
  if (hook === null || typeof hook !== 'object') throw new Error('hook must be an object');
  if (hook.point !== 'step' && hook.point !== 'tool') throw new Error("hook.point must be 'step' or 'tool'");
  if (typeof hook.name !== 'string' || hook.name === '') throw new Error('hook.name required');
  if (typeof hook.predicate !== 'function') throw new Error('hook.predicate required');
  if (typeof hook.render !== 'function') throw new Error('hook.render required');
  HOOKS.push(hook);
  return hook;
}

/** Names of registered hooks, optionally for one point. */
export function listHooks(point = undefined) {
  return HOOKS.filter((hook) => point === undefined || hook.point === point).map((hook) => hook.name);
}

/**
 * Run every hook registered on this point: cheap in-process predicates first,
 * then render only the ones that matched. Cooldown is per hook name. Mutates
 * only the cooldown bookkeeping on state.hook.lastEmit.
 */
export function evaluatePoint(point, ctx) {
  if (!POINTS.has(point)) throw new Error(`unknown hook point: ${point}`);
  const notices = [];
  const state = ctx.state ?? {};
  const hook = state.hook ?? {};
  const lastEmit = hook.lastEmit ?? {};
  const cooldown = ctx.config?.hookCooldownSteps ?? 20;
  const step = ctx.step ?? 0;
  for (const candidate of HOOKS) {
    if (candidate.point !== point) continue;
    let hit = false;
    try {
      hit = candidate.predicate(ctx) === true;
    } catch {
      hit = false;
    }
    if (!hit) continue;
    const last = lastEmit[candidate.name];
    if (typeof last === 'number' && step - last < cooldown) continue;
    let text = '';
    try {
      text = candidate.render(ctx);
    } catch {
      text = '';
    }
    if (typeof text !== 'string' || text === '') continue;
    notices.push({ key: candidate.name, tier: candidate.tier ?? 'notice', text });
    lastEmit[candidate.name] = step;
  }
  state.hook = { ...hook, lastEmit };
  return notices;
}

function budgetAnchor(state) {
  const anchor = state.anchor;
  if (anchor === null || anchor === undefined) return null;
  if (!Number.isFinite(anchor.tokens) || !(anchor.expected > 0)) return null;
  const k = Number.isFinite(state.difficulty?.k) && state.difficulty.k > 0 ? state.difficulty.k : 1;
  return { anchor, k };
}

registerHook({
  name: 'budget',
  point: 'step',
  tier: 'alert',
  predicate: (ctx) => {
    const base = budgetAnchor(ctx.state);
    if (base === null) return false;
    return ctx.tokens - base.anchor.tokens > 1.5 * base.k * base.anchor.expected;
  },
  render: (ctx) => {
    const base = budgetAnchor(ctx.state);
    if (base === null) return '';
    const spent = ctx.tokens - base.anchor.tokens;
    const threshold = 1.5 * base.k * base.anchor.expected;
    return `Tree plan cost check: this stretch used about ${Math.round(spent)} tokens; the loaded steps expect about ${Math.round(base.anchor.expected)} (difficulty ${base.k.toFixed(2)}, reminder at ${Math.round(threshold)}). Check two things: (1) did you switch to another task without moving the cursor? (2) are you going in circles or should you ask for help? If this stretch belongs elsewhere, declare it with plan_stats_void.`;
  },
});

registerHook({
  name: 'db',
  point: 'step',
  tier: 'notice',
  predicate: (ctx) => Number.isFinite(ctx.dbBytes) && ctx.dbBytes > (ctx.config?.dbWarnBytes ?? Infinity),
  render: (ctx) => `Tree plan: the session database is ${(ctx.dbBytes / 1048576).toFixed(0)} MB. Consider exporting or archiving old sessions; nothing is deleted automatically.`,
});

registerHook({
  name: 'book',
  point: 'step',
  tier: 'notice',
  predicate: (ctx) => ctx.bookChanged === true,
  render: () => 'Tree plan: the book changed on disk since this session loaded it. The plan may be stale — call plan_status and consider plan_refresh or plan_load for the new version.',
});
