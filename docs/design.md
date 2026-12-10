# Design: tree-structured execution plan

Status: implemented through R7. The contract (requirements, acceptance evidence,
phases) lives in `docs/requirements-and-acceptance.md`; this document explains the
mechanism, the reasoning that is easy to lose, and the non-goals.

## Problem

Agent sessions need *positional* guidance. A long skill file is either always in
context (bloat, decay) or must be recalled by the model (unreliable). A working plan
that the agent walks — one step at a time, with the current step's instructions in
front of it — gives guidance at the point of use and makes progress observable.

The plan is the agent's own scratch plan: it lives for the session, is cheap to
change, and is not a project-management artifact.

## Model

- **Tree**: one live tree per session, created from the book's `root.json` on first use.
- **Node**: `{id, title, text, children?, task?, done?, stats?}`. A node with children
  is a step; a leaf is guidance. Ids are unique and colon-free; tools address ids.
- **Cursor**: a `{node, expanded[]}` position; exactly one cursor is active. Multiple
  cursors allow parallel branches.
- **Completion gate**: only the active cursor's node can be completed; a node with
  children requires every child's **text to have been read** (expanded in any cursor)
  and the node itself expanded. Children need not be done — the gate guarantees the
  guidance was read, never that the work was executed. On completion the cursor moves
  to the next undone sibling, else ascends to the parent; a loaded subtree root is a
  task boundary and stops the advance.
- **Book**: `~/.dsh/tree-book/trees/<id>.json`, git-managed, project-independent.
  `plan_load` clones a book tree under a node and marks its root as a task boundary.
  The book is the durable layer; the live tree is not.
- **Persistence**: a per-session snapshot is cache only (reload/crash recovery,
  fork inheritance). It is never a document and is never merged across sessions.

## Context placement

- One static `tree-plan:protocol` section in the system prompt (stable prefix,
  cache-friendly); views come back as tool results at the tail.
- Hook notices are user-role messages at the next step boundary, marked
  `source.kind = tree-plan`; nothing moves the prefix.
- Injection happens at plan events, not once per turn (see the table below).

| Event | Injected? | What |
|---|---|---|
| First `plan_status` | yes | root window as a tool result |
| Any plan write (`complete`, `goto`, `load`, `cursor`, `reset`, `inherit`, `refresh`) | yes, once | window for the next step/batch |
| Ordinary tool calls, turns without a plan action | no | — |
| Sidebar polling | client only | HTTP read; never enters the conversation |
| After a fold removed the last view | at next plan call | rebuild the window |

Three principles: **pull, not push**; **batch is the throttle** (one batch ≈ one
window); **stable header, moving tail**. A second identical `plan_status` is
redundant — refresh only when the window is dirty (cursor outside it, a shown node
changed, or a subtree changed).

## View: a window, not the tree

1. Path root → cursor (ancestor titles with done marks).
2. Past siblings: titles only; their guidance was consumed.
3. Current node: full text.
4. Future in DFS order: remaining leaves of the current subtree first, then later
   siblings; the budget cuts only the tail.
5. Children of the current node: titles at the next level.

Why: one batch consumes one window; the window is the throttle. "Shown is read":
only full, untruncated text counts as shown. Freedom stays: `plan_goto`,
`plan_status` and new cursors are always available; the hard limits are the
completion gate and tree-safety rules.

## Persistence and branch inheritance

- Snapshot at `~/.dsh/tree-plan/sessions/<session-id>.json`; cache, never merged.
- `plan_inherit <source-session-id> [force]` copies the latest saved plan and records
  `inheritedFrom`; refuses to clobber done work unless forced.
- Seeded sessions inherit by content fingerprint: each snapshot stores its last
  message ids; a fork's inherited prefix is searched for a contiguous run (longest
  wins; no match starts empty). If DSH's deprecated synchronous event read is
  unavailable, auto-inheritance silently does not run; `plan_inherit` is the fallback.
- Deliberate non-goals: cwd/time heuristics and reading other plugins' databases.

## Operational notes

- **Client bundle inject** takes service short names (`["sidebarRightTabs","slots"]`),
  not package ids; the `package.json` `dsh.client.inject` list is separate. A package
  id there leaves the client module pending and breaks the web client boot.
- **Languages**: book nodes carry `title`/`text` plus optional `title_zh`/`text_zh`;
  `DSH_TREE_AGENT_LANG` selects what the agent reads, `DSH_TREE_USER_LANG` the panel
  default (toggle `中 / EN`). Missing translations fall back to the canonical string.
  The protocol and tool descriptions stay English (they are prompt scaffolding).
- **Storage**: SQLite for plans/stats/lineage/domain; book stays plain git. Failure
  posture and rollback are in `README.md`.

## Non-goals

- Project management: task cards, DAGs, owners, delivery tracking.
- Project-specific trees: project facts live in project docs, not the book.
- UI-side plan editing; the sidebar panel is read-only.
- Durable session state or per-turn plan snapshots.
- Executable hooks, write-back, conditional text, compression-aware views: deferred
  (R3.5, R4, R5, R6) and not part of the current contract.
