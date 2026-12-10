# Enforced boundaries

These are the few hard limits the code enforces. Each one exists to stop a specific, predictable mistake — they are not a philosophy of what the plugin is "for". Everything else is free: any order, any granularity, any book tree, any pace, multiple cursors.

| # | Enforced boundary | The mistake it prevents |
|---|---|---|
| 1 | There is no "delete tree" tool. The root node cannot be deleted; only cursors can be deleted. | Losing an in-flight plan, and the guidance position, by accident. |
| 2 | `plan_complete` completes only the node under the **active cursor**. | Completing a step from an ambiguous position or a stale view. |
| 3 | A node with children completes only after every child's text has entered context at least once and the node was expanded. Children do **not** need to be done. | Silently marking a step complete without its guidance ever being read. |
| 4 | Batch completion must follow cursor order (leaf → parent); if any step fails, nothing is saved. | Half-applied completions and a corrupted cursor. |
| 5 | A loaded subtree root is a **boundary**: auto-advance stops on it and never crosses into another subtree. | One task's chain silently continuing into a parallel task. |
| 6 | Unknown node ids and unknown trees are rejected; a book tree cannot be loaded twice in the same session. | Typos silently moving the cursor; two copies of the same task. |
| 7 | At runtime the book is read-only. `plan_load` accepts a book tree name only — not a file path. | Editing reusable guidance mid-task, or loading unreviewed JSON. |
| 8 | The view clips long sibling text but never the current node's text. | The active step's guidance disappearing from context. |

The only switch is `DSH_TREE_ALLOW_COMPLETE_UNEXPANDED=1`, which relaxes boundary 3 for narrow automation. Nothing else is configurable.

Two host rules still apply on top, and they are not plugin limits: a view is not evidence (acceptance needs real artifacts), and completing a node is not authorization (side effects still need the user's confirmation).
