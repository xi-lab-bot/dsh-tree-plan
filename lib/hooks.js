// Built-in reminder hooks: wording only, never blocking, no executables.
// A hook point is an event; the plugin evaluates in-process predicates there.
// A hook is {name, point, predicate(ctx), render(ctx)}; each predicate is
// evaluated once per step boundary and merged into one notice block.

const HOOKS = [];
const POINTS = new Set(['step', 'tool']);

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

registerHook({
  name: 'book',
  point: 'step',
  tier: 'notice',
  predicate: (ctx) => ctx.bookChanged === true,
  render: () => 'Tree plan: the book changed on disk since this session loaded it. The plan may be stale — call plan_status and consider plan_refresh or plan_load for the new version.',
});
