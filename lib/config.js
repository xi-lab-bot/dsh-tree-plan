import { homedir } from 'node:os';
import { join } from 'node:path';
import { normalizeLang } from './i18n.js';

/**
 * Runtime configuration, read from environment variables once per plugin load.
 * All values have safe defaults; the plugin works with none set.
 */
export function loadConfig(env = process.env) {
  const rawBudget = Number.parseInt(env.DSH_TREE_VIEW_BUDGET ?? '', 10);
  const bookDir = env.DSH_TREE_BOOK ?? join(homedir(), '.dsh', 'tree-book');
  const dbPath = env.DSH_TREE_DB ?? join(homedir(), '.dsh', 'tree-plan', 'tree-plan.db');
  return {
    /** Where the tree book lives. Default: ~/.dsh/tree-book. */
    bookDir,
    /** Max characters of sibling text in the view (current node text is never clipped). */
    viewBudget: Number.isFinite(rawBudget) && rawBudget >= 500 ? rawBudget : 4200,
    /** Language the agent reads the tree guidance in. Default: en. */
    agentLang: normalizeLang(env.DSH_TREE_AGENT_LANG, 'en'),
    /** Language the sidebar renders by default. Default: zh. */
    userLang: normalizeLang(env.DSH_TREE_USER_LANG, 'zh'),
    /** Built-in reminder hooks (book changed on disk). Default: on; wording only, never blocking. */
    hooksEnabled: env.DSH_TREE_HOOKS !== '0',
    /** Steps between repeats of the same hook reminder. Default: 20. */
    hookCooldownSteps: Number.isFinite(Number.parseInt(env.DSH_TREE_HOOK_COOLDOWN_STEPS ?? '', 10))
      ? Math.max(1, Number.parseInt(env.DSH_TREE_HOOK_COOLDOWN_STEPS, 10))
      : 20,
    /** Storage backend: sqlite (default) or json (fallback / opt-out). */
    storage: env.DSH_TREE_STORE === 'json' ? 'json' : 'sqlite',
    /** SQLite database path (session plans and fork lineage). */
    dbPath,
  };
}
