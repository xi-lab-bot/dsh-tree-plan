import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { normalizeLang } from './i18n.js';

function readSettings(bookDir) {
  try {
    const parsed = JSON.parse(readFileSync(join(bookDir, 'settings.json'), 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Runtime configuration, read from environment variables once per plugin load.
 * All values have safe defaults; the plugin works with none set.
 */
export function loadConfig(env = process.env) {
  const rawBudget = Number.parseInt(env.DSH_TREE_VIEW_BUDGET ?? '', 10);
  const bookDir = env.DSH_TREE_BOOK ?? join(homedir(), '.dsh', 'tree-book');
  const dbPath = env.DSH_TREE_DB ?? join(homedir(), '.dsh', 'tree-plan', 'tree-plan.db');
  const settings = readSettings(bookDir);
  return {
    /** Where the tree book lives. Default: ~/.dsh/tree-book. */
    bookDir,
    /** Max characters of sibling text in the view (current node text is never clipped). */
    viewBudget: Number.isFinite(rawBudget) && rawBudget >= 500 ? rawBudget : 4200,
    /** Allow completing a parent whose children were never shown in a view. Default: false. */
    allowCompleteUnexpanded: env.DSH_TREE_ALLOW_COMPLETE_UNEXPANDED === '1',
    /** Language the agent reads the tree guidance in. Default: en. */
    agentLang: normalizeLang(env.DSH_TREE_AGENT_LANG, 'en'),
    /** Turns after which a session that never calls plan tools gets one gentle reminder. Default: 10. */
    usageWarnTurns: Number.isFinite(Number.parseInt(env.DSH_TREE_USAGE_WARN_TURNS ?? '', 10)) && Number.parseInt(env.DSH_TREE_USAGE_WARN_TURNS ?? '', 10) >= 2 ? Number.parseInt(env.DSH_TREE_USAGE_WARN_TURNS, 10) : 10,
    /** Language the sidebar renders by default. Default: zh. */
    userLang: normalizeLang(env.DSH_TREE_USER_LANG, 'zh'),
    /**
     * Offer a "what to do next" hint in tool results and the sidebar.
     * Default: false — the plan should not nudge a free agent. Enable per
     * experiment with DSH_TREE_NEXT_HINT=1 or {"nextHint": true} in
     * <bookDir>/settings.json.
     */
    /**
     * Built-in reminder hooks (R3): over-budget rounds and externally changed
     * books. Default: on; wording only, never blocking.
     */
    hooksEnabled: env.DSH_TREE_HOOKS !== '0',
    /** Steps between repeats of the same hook reminder. Default: 20. */
    hookCooldownSteps: Number.isFinite(Number.parseInt(env.DSH_TREE_HOOK_COOLDOWN_STEPS ?? '', 10))
      ? Math.max(1, Number.parseInt(env.DSH_TREE_HOOK_COOLDOWN_STEPS, 10))
      : 20,
    /** Storage backend: sqlite (default) or json (fallback / opt-out). */
    storage: env.DSH_TREE_STORE === 'json' ? 'json' : 'sqlite',
    /** SQLite database path (session plans, stats, lineage, promotions). */
    dbPath,
    nextHint: env.DSH_TREE_NEXT_HINT === '1'
      ? true
      : env.DSH_TREE_NEXT_HINT === '0'
        ? false
        : settings.nextHint === true,
  };
}
