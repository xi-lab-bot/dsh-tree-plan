# Concepts

The plugin is deliberately small. Six concepts, one object shape.

## Core concepts

| Concept | Definition | Notes |
| --- | --- | --- |
| **Tree** | The live execution plan of one session: a root node plus its children. | Created from the book's `root.json` on first `plan_status`; kept in memory; gone when the session ends. |
| **Node** | `{id, title, text, children?}`. A node with children is a step; a leaf is guidance. | `id` is unique, non-empty, colon-free. `title` is shown in views. `text` is the guidance/instructions. |
| **Cursor** | A position in the tree: `{node, expanded[]}`. Exactly one cursor is active. | Multiple cursors let the agent park parallel branches. `expanded` records which child lists have been shown. |
| **Book** | A git-managed folder of reusable, project-independent trees: `~/.dsh/tree-book/trees/*.json`. | `root.json` is required. `plan_load` clones a book tree into the session. |
| **View** | The window returned by plan tools: ancestor path, completed sibling titles, active text, then the next DFS steps within budget. | Guidance arrives as a tool result, not as prompt text, so the cacheable prefix stays stable. |
| **Boundary** | A loaded subtree's root. Completing it stops automatic advance. | Internal flag set at load time; tree authors never write it. Keeps parallel tasks from bleeding into each other. |

## Completion

- Only the active cursor's node can be completed.
- A node with children requires **every child's text read at least once** (expanded in any cursor) and **the node shown at least once**. Children do not need to be done: the gate guarantees the guidance entered context, not that the work was executed.
- After completion the cursor moves to the next not-done sibling, descending to its first undone leaf; with no sibling it ascends to the parent and stops.
- Batch form `nodes: [leaf, ..., parent]` completes a chain in one call; every step must be the current cursor; failure rolls the whole batch back. Batch is a round-trip optimization, not a gate bypass.

## Concepts deliberately removed

These existed in earlier drafts and are **not** part of the model:

- **`task` node flag** — renamed to the internal `boundary`; authors never mark tasks in the book.
- **`src` provenance** — only needed for write-back, which is deferred (R3).
- **File-based tree loading** (`source=file`) — project-specific plans belong to the project's own tracking, not to this plugin.
- **`plan_prune`** — pruning is a project-management action; the plan is cheap and session-scoped, start a new session instead.
- **Session state persistence** — the plan is a working aid; the book is the durable artifact.
- **Hooks** (R3), **write-back/bloat limits** (R4), **conditional text** (R5), **compression-aware views** (R6) — designed, not implemented. Conditional text is a separate filter; the plugin only reads already-filtered text. The view window and injection timing are R2.5 (designed 2026-12-02).

## Terms from the original design

| Original term | In the plugin |
| --- | --- |
| 根树 / 子树 | root tree / tree loaded from the book (`plan_load`) |
| 指引 / 提示 | `node.text` |
| 钩子 | R2 (deferred) |
| 写回 / 沉淀 | R3 (deferred) |
| 膨胀限制 | R3 (deferred) |
| 条件文本 / 过滤 | R4 (separate filter) |
| 多任务 / 切换 | multiple cursors + `plan_goto` |
