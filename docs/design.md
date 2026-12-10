# Design: tree-structured execution plan

Status: implemented through R2 (sidebar panel + bilingual books). This document is the contract for what the plugin does and what it deliberately does not do.

## Problem

Agent sessions need *positional* guidance. A long skill file is either always in context (bloat, decay) or must be recalled by the model (unreliable). A working plan that the agent walks — one step at a time, with the current step's instructions in front of it — gives guidance at the point of use and makes progress observable.

The plan is not a document and not a project-management system. It is the agent's own scratch plan: it lives for the session, is cheap to change, and disappears when the session ends.

## Model

- **Tree**: one live tree per session, created from the book's `root.json` on first use.
- **Node**: `{id, title, text, children?, task?, done?}`. A node with children is a step; a leaf is guidance. Ids are unique and colon-free; titles may repeat but tools address ids.
- **Cursor**: a `{node, expanded[]}` position. Exactly one cursor is active. Multiple cursors allow parallel branches; `plan_goto` moves the active one.
- **Completion**: only the active cursor's node can be completed. A node with children requires every child done **and** expanded. On completion the cursor moves to the next not-done sibling (descending to its first undone leaf); if there is none, it ascends to the parent and stops. A loaded subtree root (`boundary: true`) is a task boundary: completing it stops, so one task never walks into another.
- **Batch**: `plan_complete {nodes: [...]}` completes a leaf→parent chain in one call; every step must be the current cursor; failure rolls the whole batch back. Batch exists to reduce model round-trips, not to bypass the parent/child gate.
- **Book**: `~/.dsh/tree-book/trees/<id>.json`, git-managed, project-independent. `plan_load` clones a book tree under a node and marks its root as a task boundary. The book is the durable, reusable layer; the live tree is not persisted.

## Context placement

- A static `tree-plan:protocol` section is added once to the system prompt (stable prefix; cache-friendly).
- Views are returned only as tool results at the tail. Hook notices are injected as user-role messages at the next step boundary (tail-only, `source` marks `tree-plan`); nothing moves the prefix or the protocol.
- Rationale: prefix stability dominates cache economics; moving state belongs in the newest messages.

## Acceptance

**R0 — minimal loop (done).** Session starts with the root tree; `plan_status` shows path/current/siblings/children; completing a leaf advances; completing the last child lands on the parent; parent cannot complete before children; a task boundary stops advance.

**R1 — usable core (done).** Stable ids shown in the view and validated (unique, no colon); batch completion with rollback; `plan_goto` and multi-cursor management; load a reusable tree from the book; protocol injected; unit tests green.

Metrics for the next round: the agent can finish a real multi-step task without leaving the tree; no duplicate/ambiguous node addressing; batch reduces tool calls materially vs single completion.

## Roadmap

**R3 — built-in reminder hooks (planned).** No blocking and no executables in the MVP. Hook points are events — `enter`, `complete`, `turn`, `step`, `tool`, `book` — and the default hooks are in-process functions owned by the plugin. A cost-reminder hook compares, since the last plan-state write, cumulative tokens against `1.5 × difficulty × Σ mean_tokens(expanded, undone)`, where `difficulty` is a session-scoped EWMA (α = 0.1, clamped [0.5, 3]) stored in the snapshot; node means live in the book sidecar `trees/<name>.stats.json` (committed in batches, split across batch-completed nodes by their means). Notices are buffered, flushed once at the next step boundary as user-role messages marked `tree-plan`, and cooldown-gated (`DSH_TREE_HOOK_COOLDOWN_STEPS`). Tiers change wording only. External hooks are not restricted by frequency: when added (R3.5) they run in a long-lived daemon speaking JSON-lines over stdio — one spawn per session, batched per step — instead of one subprocess per event.

**R4 — write-back and bloat control.** `plan_writeback` to append distilled experience into a book node, with three checks (works in another project? already in the book? method vs project fact?) and a git commit. Hard per-node character cap while the tree is small; beyond a size threshold, degrade to a warning ("node is oversized; trim before adding") so the agent calibrates granularity from existing nodes.

**R5 — conditional text (separate filter).** A pre-filter over book text: lines prefixed `[condition]` are included only when the condition matches (e.g. user name, profile). Not part of the main plugin; the plugin reads already-filtered text.

**R6 — compression-aware views.** Distant subtree details are not injected; the view names them and the agent can `plan_goto` to load them. Later, compress/collapse completed branches; the book stays the durable source.

**R7 — persistence and branch inheritance (delivered 0.2.4).** Per-session snapshots (`~/.dsh/tree-plan/sessions/<id>.json`) restore a plan after a reload; seeded fork sessions inherit a plan by matching the last message-id fingerprint of a same-cwd snapshot; `plan_inherit` remains the explicit fallback. The snapshot is a cache, not a document.

## Non-goals

- Project management: task cards, DAGs, owners, delivery tracking.
- Project-specific trees: project facts stay in project docs; the book is reusable guidance only.
- A full UI: the tree is text, addressed by tools. A read-only sidebar panel (R2) exists; UI-side editing is deferred.
- Durable session state: the plan is session-scoped; the book is the durable artifact.

## Open questions

1. Multi-cursor UX: when several cursors are shelved, the view lists them by node id only; is a name needed?
2. View budget: the window clips the tail at ~4200 chars; the rule (DFS order) is fixed, the knob is still open.
3. Hook trust: executable hooks are deferred (R3.5); when added they require explicit opt-in, a timeout, and a review of the book change.


## Sidebar panel (addition after MVP)

A read-only Tree Plan tab in the right sidebar reads the session plan from `GET /tree-plan/state?session=<id>`. The host returns the authoritative state (tree, all cursors, book list) plus the rendered view; the client polls every 2s while open. This avoids parsing the conversation, works with multiple cursors, and is empty rather than stale when no plan exists yet. UI-side plan editing is intentionally out of scope for now.

## Client bundle injection (2026-12-02)

`exports.inject` in a client bundle takes **service short names**, not package ids:
`ctx.reflect.provide("sidebarRightTabs", ...)` publishes the service, and a bundle
must list `["sidebarRightTabs", "slots"]` (plus anything else it uses). Injecting a
package id (for example `@deepseek-ai/dsh-client-ui-sidebar-right`) leaves the client
module pending forever and fails the web client boot. The `dsh.client.inject` field in
`package.json` is the package-name dependency list; the two are different lists.

## Language: agent and user are independent (2026-12-02)

Book nodes carry canonical strings (`title`, `text`) plus optional Chinese variants
(`title_zh`, `text_zh`). One structure, no parallel book files: translations cannot
drift structurally because they live on the same node.

- `DSH_TREE_AGENT_LANG` selects the language of the view returned to the agent by
  the tools (and the guidance it reads). Default `en`; `zh` works when the book has
  Chinese text.
- `DSH_TREE_USER_LANG` selects the sidebar's default language; the panel has a
  `中 / EN` toggle and fetches the same state with `?lang=`.
- Missing translations fall back to the canonical string, so a single-language book
  keeps working.

The protocol section and tool descriptions stay English: they are prompt scaffolding
for the model, not book content. Localizing them is a separate change with a cache
cost (the system prompt is the stable prefix).

## Injection timing: when the plan enters context (2026-12-02)

Injection is expensive, so the plan injects at plan events, never once per turn.

| Event | Injected? | What | Cost |
|---|---|---|---|
| Session start, first `plan_status` | yes | protocol is already in the system prefix; the root window comes back as a tool result | one view |
| Any plan tool call (`complete`, `goto`, `load`, `cursor`, `reset`, `refresh`) | yes, once per call | the window for the next step or batch | one view per call |
| Ordinary tool calls, turns with no plan action | no | — | 0 |
| Sidebar polling | client only | HTTP read; never enters the conversation | 0 agent tokens |
| After a context fold removed the last view | yes, at the next plan call | rebuild the current window | one view |

Principles:

1. **Pull, not push.** The agent asks; the plan answers. Per-turn system injection
   would pay one view every turn and keep the moving tail unstable.
2. **Batch completion is the throttle.** One batch = one returned window; bigger
   batches = fewer injections. Window size should match what one batch can consume.
3. **Inject only when the window is dirty.** Stale means: the cursor moved outside
   the window, a shown node changed (done/expanded/text refreshed), or a subtree was
   loaded/reset. A second `plan_status` with no change is redundant.
4. **Stable header, moving tail.** Protocol lives in the system prefix (cached);
   windows are tool results at the tail (append-only).
5. **Compression coupling (roadmap).** After a fold removes the last window, the
   agent's view is stale even if the cursor stayed put; the next plan call rebuilds
   it. A pre-step dirty check could re-inject once, but that is R5.


## View: a window over the future (2026-12-02)

The view is not the whole tree; it is a window sized to cover the next batch of work.
Order and content:

1. **Path**: root to the active cursor, ancestor titles only (with done marks).
2. **Past siblings**: titles only (with done marks), no text. Their guidance was already
   consumed; titles keep orientation ("where am I, what is covered").
3. **Current node**: full text.
4. **Future, in DFS order**: the remaining leaves of the current subtree first (their
   text), then later siblings (their text), and so on; the budget cuts the tail only.
   When the cursor is a leaf, this naturally yields later-sibling text.
5. **Children of the current node**: titles at the next level; the DFS sequence above
   carries their text within the budget.

Why this order:

- A batch completes a chain: children before the parent, then the next sibling. The
  window must contain the guidance that batch will consume.
- The window is the injection throttle: one batch is about one window.
- Completion gate (2026-12-04): a parent may be completed once every child's text has
  entered context at least once (expanded in any cursor) and the node itself is expanded.
  Children do **not** need to be done. Marking a node done remains a real feature and a
  record of work; the gate only guarantees the guidance was read, never that the work was
  executed. This is the freedom boundary: the plugin enforces "nothing is marked complete
  blind", not "everything is finished".
- Freedom: the window says what is loaded, not what must be done. `plan_goto`,
  `plan_status` and new cursors stay available; hard limits remain the completion gate
  and the tree-safety rules.

Dirty refresh: recompute when the cursor moves outside the window, a shown node changes
(done/expanded/text), or a subtree is loaded/reset; a second identical view is redundant.

## Session persistence and branch inheritance (2026-12-03)

- A per-session snapshot at `~/.dsh/tree-plan/sessions/<session-id>.json` exists only for reload/crash recovery; it is cache, never a document, and is never merged across sessions implicitly.
- `plan_inherit <source-session-id> [force]` explicitly copies the source's last saved plan, records `inheritedFrom`, and recomputes stale markers. It refuses to clobber a plan with done nodes unless forced.
- Auto-inheritance for seeded sessions matches a content fingerprint, not a time window: each snapshot stores the last message ids of its session; a fork's inherited prefix is searched for a snapshot fingerprint (contiguous run), longest match wins, no match starts empty. It relies on DSH's deprecated synchronous event read; if that read is unavailable the feature silently does not run and `plan_inherit` remains the fallback. Deliberate non-goal: a cwd/time heuristic (rejected as too fragile), and reading other plugins' databases.
- Semantics are always "latest saved state", not a historical branch point; per-turn plan snapshots are a non-goal.

## Session-start reminder (2026-12-04)

The static protocol states "call plan_status at session start". That is a standing rule; models can skip it (observed in the pilot). A plugin-side `agent/pre-step` hook therefore injects one short user message when the session has neither an in-memory plan nor a saved snapshot: "this session has no plan yet; call plan_status". It fires at most once per session; a session with a snapshot never gets it. No DSH change; the message becomes part of the transcript at the first step, after which the prefix is stable.
