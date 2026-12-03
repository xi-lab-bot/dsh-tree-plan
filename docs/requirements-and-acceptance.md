# Requirements and acceptance

- Version: 0.2 (2026-12-02)
- Status: R0, R1, R2, R2.5, R7 delivered; R3–R6 planned (2026-12-03)
- Companion documents: `design.md` (mechanism), `concepts.md` (terms), `boundaries.md` (hard limits)

## One-sentence goal

Let an agent walk a reusable **tree of guidance**: a session starts from a root tree, subtrees are loaded on demand, completing a node advances the cursor, guidance appears where it is consumed, the context prefix stays cache-stable, and distilled method can be written back into a git-managed book.

## Principles (conflicts resolve in this order)

1. One live tree per session; the book is global and shared. Trees and node text are plain text, versioned with git.
2. Freedom by default: order is not enforced, jumping and multiple cursors are allowed. Only the completion gate and side-effect confirmations are hard.
3. What the framework can do automatically is not left to model discipline (advance, expansion marks, batch, timing).
4. Cache-friendly context: one static protocol section in the system prompt; views appear only as tool results at the tail.
5. The tree governs **how**; **what** and **done when** live in the root node and in the user's acceptance criteria.
6. The book holds project-independent method. Project facts stay in project documents.

## Terms

| Term | Meaning |
| --- | --- |
| Node | Smallest unit: `{id, title, text, children?}`. With children it is a step; without, guidance. |
| Tree | The complete session tree, rooted at the book's `root` tree. |
| Subtree | A book tree loaded under a node; its root is a task boundary and auto-advance stops there. |
| Book | Global tree library at `~/.dsh/tree-book/trees/*.json`, git-managed. |
| Cursor | The active position. Several cursors may exist; exactly one is active. |
| Expanded | A node whose children have entered context. A parent cannot complete before all children are done and expanded. |
| Complete | `plan_complete` marks a node done; the cursor advances; parent/child rules apply. |
| View | The window returned by plan tools: root→cursor path, completed sibling titles, active text, then the next DFS steps within budget. |

## Impact map (requirement → surfaces → evidence)

The map is part of the requirements, not a separate artifact (m04738). If a row has no evidence, the requirement is not accepted.

| Requirement / principle | Affected surfaces | Evidence | Main risk |
| --- | --- | --- | --- |
| R0 loop (start, complete, advance, parent gate, boundary) | `lib/state.js` (`completeNode`, `advanceAfterComplete`), `lib/view.js`, `index.js` pre-step nudge | `test/state.test.mjs`; live smoke | fixed by the one-time nudge (F2) |
| R1 ids, batch, cursors, load | `lib/state.js`, `index.js`, `lib/view.js` | state tests, smoke | batch crossing parents is a default, not configurable |
| R2 sidebar (tree, injection sections, i18n toggle) | `client.js`, `index.js` endpoint, `lib/i18n.js` | endpoint JSON, screenshots | client boot depends on service short-name inject; no client unit tests |
| R2.5 window + injection timing | `lib/view.js`, `index.js` protocol | `test/window.test.mjs` (5) | budget never exercised on a large book; later-sibling text may dominate |
| R3 completion hooks | not implemented | — | hook trust / arbitrary executables |
| R4 write-back + bloat | not implemented | — | project facts leaking into the book |
| R5 conditional text | not implemented (separate pre-filter) | — | filter syntax and counts |
| R6 compression-aware views | not implemented | — | coupling to billion's fold events |
| R7 persistence + branch inheritance | `lib/state.js` (`saveState`/`loadSnapshot`/`inheritState`), `index.js` (`plan_inherit`) | `test/state.test.mjs` (roundtrip, inherit, force) | manual source id; no TTL; non-atomic write |
| Freedom principle | `plan_goto`, `plan_cursor` | state tests | agents may park cursors and forget them (view marks all) |
| Cache principle | static protocol section; tool-tail views | design.md, protocol text | per-step injection creeping back in |
| Book authority | `lib/book.js`, `scripts/doctor.js`, tree-book git | doctor on 9 live trees / 7 examples | project facts drifting into nodes |
| i18n | `lib/i18n.js`, `lib/view.js`, `client.js` | i18n tests | two operating books untranslated (F5) |
| Privacy (no network) | docs `boundaries.md`, `feedback.md` | inspection only | no automated check (F11) |

## Phased requirements and acceptance

### R0 — minimal loop (delivered 2026-12-01)

Session starts with the root tree; `plan_status` shows path/current/siblings/children; completing a leaf advances; completing the last child lands on the parent; a parent cannot complete before its children; a task boundary stops advance.

**Accepted when**: the loop above works in a live session and tests cover advance, parent gating, boundary stop. Session start: a one-time nudge is injected when the session has neither a plan nor a snapshot, so the agent calls `plan_status` without relying on protocol discipline (m05077).

### R1 — usable core (delivered 2026-12-01)

Stable ids shown in the view and validated (unique, no colon); batch completion with all-or-nothing rollback; `plan_goto` and cursor management (new, activate, shelve, delete); load a reusable tree from the book; protocol injected into the system prompt.

**Accepted when**: ids are unambiguous in the view; batch reduces model rounds materially; loading a subtree works twice with distinct roots and stops at the boundary; tests green.

### R2 — human visibility and bilingual books (delivered 2026-12-02)

A read-only **Tree Plan** tab in the right sidebar shows, structure first: the full tree with node ids, ✓ marks, cursor markers (`←c1(current)`) and each leaf's guidance text inline, plus cursor markers on the tree and the active cursor in the meta line; below that, what the plugin injects — the fixed protocol section and the tool-result view, verbatim with character counts — and the book list. It reads the host's authoritative per-session state (`GET /tree-plan/state?session=<id>&lang=zh|en`), never the transcript, refreshes every 2 s, shows an empty state before `plan_status`, and has a 中/EN toggle.

Book nodes carry canonical strings plus optional `title_zh`/`text_zh` on the same node (no parallel files). `DSH_TREE_AGENT_LANG` (default `en`) selects the language the agent reads; `DSH_TREE_USER_LANG` (default `zh`) selects the panel's default, independent of the agent side.

**Accepted when**: the tab renders without breaking the web client; a block's max height equals its content height and open blocks share the pane without exceeding it; the endpoint returns protocol/view/cursors/books with counts; the language toggle changes only the panel; tests green.

### R2.5 — view window and injection timing (delivered 2026-12-03)

The view returned by plan tools is a **window over the future**, not the full tree:
ancestor path; completed past siblings as titles only; the active node's full text;
then the DFS sequence of remaining leaves under the current subtree followed by later
siblings' text, the budget cutting only the tail. Injection happens only at plan
events (first `plan_status`, each plan tool call, and the first call after a context
fold removed the last view); there is no per-turn system injection. Batch completion
returns one window, so bigger batches mean fewer injections.

**Accepted when**: a branch cursor shows its remaining leaves before later siblings;
past sibling titles appear without their text; the budget truncates the tail, never
the active node; a leaf cursor yields later-sibling text; tests cover the window;
and no injection path exists outside tool results.

### R3 — completion hooks (planned)

Executable hooks on node completion with a fixed I/O contract (`{node, session, cwd, duration}` → text). First preset: record per-task completion time and, when a duration is statistically abnormal, return a text block asking the agent to analyze and decide whether to distil. Hooks are part of the book; a hook added or changed through tools is trusted; unexpected external edits surface as an exception-handling subtree.

**Accepted when**: a hook runs on completion, returns text into the tool result, never mutates tree structure, and honours a timeout; the timing hook detects a synthetic anomaly in a test.

### R4 — write-back and bloat control (planned)

`plan_writeback` appends distilled method to a book node after three checks (works in another project? already in the book? method vs project fact?), committing to git. Hard per-node character cap while the tree is small; beyond a size threshold it degrades to a warning so the agent calibrates granularity from existing nodes.

**Accepted when**: write-back round-trips through the book with a git commit; project facts are rejected; oversized nodes warn instead of truncating silently.

### R5 — conditional text (separate filter, planned)

Book text may carry condition-prefixed lines; a filter removes lines whose condition is false before the plugin reads the text. Conditional text does not count against the node character cap.

**Accepted when**: the same book with two different conditions produces two different views; unfiltered text is unchanged.

### R7 — session persistence and branch inheritance (implemented 2026-12-03)

**Same-session recovery.** A per-session snapshot (`DSH_TREE_STATE_DIR`, default `~/.dsh/tree-plan/sessions/`) restores done marks and cursors after a plugin reload or crash of the same session. It is cache, not a document; a new session starts from the book; restore is strictly keyed by session id.

**Branch inheritance.** A seeded (forked) session inherits automatically when the fork's inherited message prefix contains a saved snapshot's fingerprint: snapshots store the last few message ids of their session; the child searches the inherited prefix for a contiguous run, the longest match wins, and no match starts from the book. The copy records `inheritedFrom.auto`, recomputes `⚠stale`, and `plan_reset` can discard it. The match reads DSH's deprecated synchronous event API; if that API is unavailable the auto path does not run (no guessing) and `plan_inherit <source-session-id> [force]` remains the explicit fallback. No DSH host change; no reading of other plugins' databases; no time-window heuristic.

Accepted when: reload restores done/cursor; a missing/corrupt snapshot falls back to the book; a matching fingerprint copies done/cursor and provenance; a non-matching/throwing prefix starts empty; an explicit inherit without `force` fails when the target has done nodes; no cross-session merge happens implicitly.

### R6 — compression-aware views (planned)

Distant completed subtrees are summarized rather than inlined; the view names them so the agent can `plan_goto` for detail. Book remains the durable source.

**Accepted when**: a deep tree stays under the view budget; navigating to a summarized branch restores detail.

## Quality bars

- Unit tests: `npm test` green (currently 30).
- No network access from the plugin; no telemetry; feedback is user-submitted.
- Context cost: the protocol section is fixed and small; per-turn additions are tool results only.
- Public repo hygiene: one squashed release commit, terms/secret scan, MIT license.

## Non-goals

- Project management: cards, DAGs, owners, delivery tracking.
- Durable session state: the plan is session-scoped; the book is durable.
- UI-side plan editing (jump/edit from the sidebar) — deferred.
- Storing secrets or private user data in books.

## Change log

- 2026-12-01 — R0/R1 implemented; first public commit.
- 2026-12-02 — R2: sidebar panel, bilingual books, content-height layout rule, client-inject fix; version 0.2.0.
- 2026-12-02 — R2.5 designed: DFS view window + injection timing (implementation pending); docs updated before code.
- 2026-12-03 — user stories + impact map added; status/R2.5/R7 drift fixed; first-hand inputs recorded (m04738/m05018/m05041).
- 2026-12-03 — F2 resolved: one-time pre-step nudge when no plan/snapshot; F5 books translated; protocol lead sentence; completion error hint (m05077).
