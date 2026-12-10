# Requirements and acceptance

- Version: 0.2 (2026-12-02)
- Status: R0, R1, R2, R2.5, R3, R7 delivered; R4–R6 planned (2026-12-03)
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

## Semantics: shown is read

The model's attention covers every token in the context window, so "was shown", "is in context" and "was read" are three faces of one fact (principal, m06731). There is no independent "the model did not read it" state to track. Implementation consequences: (1) one record — `shown` — is enough; do not model three states; (2) a completion gate may rely on `shown`; (3) truncation is the only false positive: partially clipped text never entered the window, so only full, untruncated renders count as `shown`; (4) folded-away text left the window, but its `shown` history remains valid evidence of what was once attended to.

## Terms

| Term | Meaning |
| --- | --- |
| Node | Smallest unit: `{id, title, text, children?}`. With children it is a step; without, guidance. |
| Tree | The complete session tree, rooted at the book's `root` tree. |
| Subtree | A book tree loaded under a node; its root is a task boundary and auto-advance stops there. |
| Book | Global tree library at `~/.dsh/tree-book/trees/*.json`, git-managed. |
| Cursor | The active position. Several cursors may exist; exactly one is active. |
| Expanded / shown | A node whose text was rendered (fully, not truncated) in a view. Per the attention theorem, text in the context window is attended to — shown, in-context and read are the same fact; there is no separate 'unread' state. The only boundary is the window: clipped text never entered it, folded text left it. A parent can complete once every child's full text has been shown at least once (in any cursor); children do not need to be done. |
| Complete | `plan_complete` marks a node done; the cursor advances; parent/child rules apply. |
| View | The window returned by plan tools: root→cursor path, completed sibling titles, active text, then the next DFS steps within budget. |
| Cockpit | Title-only lines for every cursor; appended to `plan_status` when more than one cursor exists. Same renderer family as the window, no guidance text. |

## Impact map (requirement → surfaces → evidence)

The map is part of the requirements, not a separate artifact (m04738). If a row has no evidence, the requirement is not accepted.

| Requirement / principle | Affected surfaces | Evidence | Main risk |
| --- | --- | --- | --- |
| R0 loop (start, complete, advance, parent gate, boundary) | `lib/state.js` (`completeNode`, `advanceAfterComplete`), `lib/view.js`, `index.js` pre-step session-start reminder | `test/state.test.mjs`; live smoke | fixed by the behaviour-based reminder (F2) |
| R1 ids, batch, cursors, load | `lib/state.js`, `index.js`, `lib/view.js` | state tests, smoke | batch crossing parents is a default, not configurable |
| R2 sidebar (tree, injection sections, i18n toggle) | `client.js`, `index.js` endpoint, `lib/i18n.js` | endpoint JSON, screenshots | client boot depends on service short-name inject; no client unit tests |
| R2.5 window + injection timing | `lib/view.js`, `index.js` protocol | `test/window.test.mjs` (5) | budget never exercised on a large book; later-sibling text may dominate |
| R3 reminder hooks (built-in) | delivered 0.3.2; usage fallback + stats gating + void 0.3.16; `plan_books` 0.3.17–0.3.18 | `test/hooks.test.mjs` (6) | wording only, never blocks; no executables in MVP |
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

**Accepted when**: the loop above works in a live session and tests cover advance, parent gating, boundary stop. Session start: if the first five steps pass without any plan tool call, one short reminder is injected; this is behaviour-based, so fresh, forked, and reloaded sessions behave the same (m05077, m06061).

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

### R3 — built-in reminder hooks (delivered 0.3.1; usage fallback, stats gating and `plan_stats_void` in 0.3.16)

No blocking, and no executables in the MVP. Two independent reminders: (a) **usage fallback** — after `DSH_TREE_USAGE_WARN_TURNS` (default 10) turns without any `plan_*` call, one hint per stretch; any plan call resets it (book-agnostic; replaces the one-shot adoption reminder); (b) **cost budget** — only when at least one currently expanded node belongs to a book with `stats: true` (default off; `software-build` and `debugging` are on); the expected budget comes only from those nodes' recorded means. Hooks register on a point (`step` or `tool`); each hook owns its predicate and renderer, and the evaluator runs every hook on that point and merges the matched notices once per step. At each model-step boundary the plugin evaluates the `step` hooks together:

1. **over budget** — since the last **write** to the plan state (complete/goto/cursor/load/reset/inherit/refresh; a read-only `plan_status` does not reset it), the task's cumulative tokens exceed `1.5 × difficulty × Σ mean_tokens(expanded nodes from `stats: true` books)`; `difficulty` is a session-local EWMA (α = 0.1, clamped to [0.5, 3]) of observed vs expected tokens, stored in the session snapshot and never in the book; rounds/tool-calls are the fallback while token data is unavailable;
2. **book changed outside the plugin** — the tree-book hash differs from the hash in the session snapshot → one notice;
3. **completion hints** — `plan_complete` appends "remaining leaves" / "incomplete children" hints to its tool result (tool-triggered, not a hook runner).

Node statistics back the budget: each node carries a global `stats: {samples, mean_tokens, mean_rounds}`, stored in a sidecar `trees/<name>.stats.json` that is part of the book and committed in batches at task end. A batch completion splits the segment's tokens/rounds across the completed nodes proportional to their current means (equal share when a mean is missing), then updates the means incrementally.

A declaration tool `plan_stats_void [node] [count] --reason` resets the pending stretch (so it is not attributed) and, for a completed node, removes the last recorded samples and recomputes its means; an append-only `stats_voids` row records the reason. Alerts are buffered and flushed once at the next step boundary as user-role messages whose `source` marks `tree-plan`; a cooldown (`DSH_TREE_HOOK_COOLDOWN_STEPS`, default 20) prevents repeats per trigger. Tiers `info | notice | alert` change wording and length only. Executable hooks and the completion-timing distillation prompt are deferred to R3.5 (explicit opt-in, timeout, trust rules).

**Accepted when**: the cooldown blocks a duplicate; an externally changed book produces a notice; a batch completion attributes the segment's tokens across the completed nodes; a session whose observed cost stays within 1.5× expected produces no notice; no trigger mutates state or blocks a completion.

### R4 — write-back and bloat control (planned)

`plan_writeback` appends distilled method to a book node after three checks (works in another project? already in the book? method vs project fact?), committing to git. Hard per-node character cap while the tree is small; beyond a size threshold it degrades to a warning so the agent calibrates granularity from existing nodes.

**Accepted when**: write-back round-trips through the book with a git commit; project facts are rejected; oversized nodes warn instead of truncating silently.

### R5 — conditional text (separate filter, planned)

Book text may carry condition-prefixed lines; a filter removes lines whose condition is false before the plugin reads the text. Conditional text does not count against the node character cap.

**Accepted when**: the same book with two different conditions produces two different views; unfiltered text is unchanged.

### R7 — session persistence and branch inheritance (implemented 2026-12-03, SQLite 2026-12-04)

**Same-session recovery.** Plans live in SQLite (`DSH_TREE_DB`, default `~/.dsh/tree-plan/tree-plan.db`) and are restored after a plugin reload or crash of the same session. `DSH_TREE_STORE=json` restores the previous file-snapshot behavior. It is cache, not a document; a new session starts from the book; restore is strictly keyed by session id.

**Branch inheritance.** A seeded (forked) session inherits automatically when the fork's inherited message prefix contains a saved snapshot's fingerprint: snapshots store the last few message ids of their session; the child searches the inherited prefix for a contiguous run, the longest match wins, and no match starts from the book. The copy records `inheritedFrom.auto`, recomputes `⚠stale`, and `plan_reset` can discard it. The match reads DSH's deprecated synchronous event API; if that API is unavailable the auto path does not run (no guessing) and `plan_inherit <source-session-id> [force]` remains the explicit fallback. No DSH host change; no reading of other plugins' databases; no time-window heuristic.

Accepted when: reload restores done/cursor; a missing/corrupt snapshot falls back to the book; a matching fingerprint copies done/cursor and provenance; a non-matching/throwing prefix starts empty; an explicit inherit without `force` fails when the target has done nodes; no cross-session merge happens implicitly.

### R6 — compression-aware views (planned)

Distant completed subtrees are summarized rather than inlined; the view names them so the agent can `plan_goto` for detail. Book remains the durable source.

**Accepted when**: a deep tree stays under the view budget; navigating to a summarized branch restores detail.

## Quality bars

- Unit tests: `npm test` green (currently 48).
- No network access from the plugin; no telemetry; feedback is user-submitted.
- Context cost: the protocol section is fixed and small; per-turn additions are tool results only.
- Public repo hygiene: one squashed release commit, terms/secret scan, MIT license.

## Non-goals

- Project management: cards, DAGs, owners, delivery tracking.
- Durable session state: the plan is session-scoped; the book is durable.
- UI-side plan editing (jump/edit from the sidebar) — deferred.
- Storing secrets or private user data in books.

## Open design: storage and domain books (2026-12-04, proposed)

Not implemented; recorded so later work does not re-litigate direction.

- **Book stays git.** Method trees (and future controlled docs) remain plain-text git files: reviewable, diffable, rollback-able.
- **Session-side data moves to SQLite.** Plan state (tree + cursors + done + difficulty + hook state), node statistics, and fork lineage indexes go into one embedded `tree-plan.db` (Node 24 `node:sqlite`, no native dependency; path `~/.dsh/tree-plan/tree-plan.db`). The DB is derived/rebuildable cache, never the authority; the book is the authority.
- **Domain/session books (reserved).** Rows carry `scope` (global/project/session); domain-local notes and proposed nodes live in the DB so they do not pollute the global book.
- **Domain layer = candidate pool (reserved).** Every node/fact recorded in a project/session scope is by definition a candidate for distillation; no separate "candidate" flag is needed. Provenance is mandatory for every node, global and domain: a global node records its source (SKILL name, URL, book, or "derived from project X"); a domain node records the session, the turn/round, the task, and the evidence; a promotion edge links a domain node to the global node it became. Distillation selects from the domain pool, strips project facts, merges, and promotes via a git commit — or rejects.
- **Distillation (design only).** After a task completes and all loaded subtrees are done or removed, load a "distillation" tree: collect evidence, identify candidates, strip project facts, merge per separation/aggregation, promote via a git commit or reject. A `step` hook may trigger the reminder; it must not rewrite the book silently.
- **Revisit triggers:** concurrent session writes causing lost updates; stats needing cross-session queries; lineage needing an index; book above ~1k nodes; any need for domain-scoped books in real use.

Accepted when (when implemented): restart/fork/reload restore identical plans through the DB; concurrent sessions do not lose stats; a fork resolves its parent via the lineage index; the book remains a valid git tree with no session data.

## Change log

- 2026-12-01 — R0/R1 implemented; first public commit.
- 2026-12-02 — R2: sidebar panel, bilingual books, content-height layout rule, client-inject fix; version 0.2.0.
- 2026-12-02 — R2.5 designed: DFS view window + injection timing (implementation pending); docs updated before code.
- 2026-12-03 — user stories + impact map added; status/R2.5/R7 drift fixed; first-hand inputs recorded (m04738/m05018/m05041).
- 2026-12-03 — F2 resolved: one-time pre-step nudge when no plan/snapshot; F5 books translated; protocol lead sentence; completion error hint (m05077).
- 2026-12-04 — session-start nudge replaced by a usage fallback; storage MVP 0.3.4; reminder 0.3.5 (m06061).
- 2026-12-07…09 — gate revised to "children text read" (0.3.13); one behavioural reminder (0.3.14); cockpit (0.3.15).
- 2026-12-08 — usage fallback settled at 10 turns, any plan call resets (m06820–m06827); stats gated per book, `plan_stats_void` (0.3.16).
- 2026-12-10 — `plan_books` catalog (0.3.17), compact two-level catalog (0.3.18).
- 2026-12-03 — hooks implemented (budget/book reminders; 0.3.3 adds a registration layer); 48 tests.
- 2026-12-04 — storage/domain-book direction recorded (proposed; DB = derived cache; candidates/provenance reserved; distillation design only).
- 2026-12-04 — storage implemented (0.3.4): SQLite for plans/stats/lineage with JSON fallback and one-time import; book unchanged.
