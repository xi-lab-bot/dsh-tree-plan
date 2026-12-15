# Requirements and acceptance

- Version: 0.3 (2026-12-15)
- Status: R0, R1, R2, R2.5, R3, R7 delivered; R4, R6 planned. Conditional text, domain tools, statistics/usage reminders and controlled documents were removed in 0.4.3 — the plugin is deliberately tree + book + view + session snapshot + fork inheritance again.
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

The model's attention covers every token in the context window, so "was shown", "is in context" and "was read" are three faces of one fact. There is no independent "the model did not read it" state to track. Implementation consequences: (1) one record — `shown` — is enough; do not model three states; (2) a completion gate may rely on `shown`; (3) truncation is the only false positive: partially clipped text never entered the window, so only full, untruncated renders count as `shown`; (4) folded-away text left the window, but its `shown` history remains valid evidence of what was once attended to.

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

The map is part of the requirements, not a separate artifact. If a row has no evidence, the requirement is not accepted.

| Requirement / principle | Affected surfaces | Evidence | Main risk |
| --- | --- | --- | --- |
| R0 loop (start, complete, advance, parent gate, boundary) | `lib/state.js` (`completeNode`, `advanceAfterComplete`), `lib/view.js`, `index.js` pre-step book-changed hook | `test/state.test.mjs`; live smoke | fixed by the read-based completion gate (F2) |
| R1 ids, batch, cursors, load | `lib/state.js`, `index.js`, `lib/view.js` | state tests, smoke | batch crossing parents is a default, not configurable |
| R2 sidebar (tree, injection sections, i18n toggle) | `client.js`, `index.js` endpoint, `lib/i18n.js` | endpoint JSON, screenshots | client boot depends on service short-name inject; no client unit tests |
| R2.5 window + injection timing | `lib/view.js`, `index.js` protocol | `test/window.test.mjs` (5) | budget never exercised on a large book; later-sibling text may dominate |
| R3 reminder hooks (built-in) | `lib/hooks.js` (`registerHook`, `evaluatePoint`); book-changed notice in `index.js` pre-step | `test/hooks.test.mjs` | wording only, never blocks; no executables |
| R4 write-back + bloat | not implemented | — | project facts leaking into the book |
| R5 conditional text | removed in 0.4.3 | — | session-dependent info belongs in plan nodes/session state, not in book templates |
| R6 compression-aware views | not implemented | — | coupling to billion's fold events |
| R7 persistence + branch inheritance | `lib/state.js` (`saveState`/`loadSnapshot`), `lib/storage.js`, `index.js` auto-inherit | `test/state.test.mjs`, `test/storage.test.mjs` | deprecated event-read API; no TTL |
| Freedom principle | `plan_goto`, `plan_cursor` | state tests | agents may park cursors and forget them (view marks all) |
| Cache principle | static protocol section; tool-tail views | design.md, protocol text | per-step injection creeping back in |
| Book authority | `lib/book.js`, `scripts/doctor.js`, tree-book git | doctor on examples and the live book | project facts drifting into nodes |
| i18n | `lib/i18n.js`, `lib/view.js`, `client.js` | i18n tests | two operating books untranslated (F5) |
| Privacy (no network) | docs `boundaries.md`, `feedback.md` | inspection only | no automated check (F11) |

## Phased requirements and acceptance

### R0 — minimal loop (delivered 2026-12-01)

Session starts with the root tree; `plan_status` shows path/current/siblings/children; completing a leaf advances; completing the last child lands on the parent; a parent can complete only after every child's text has been read; a task boundary stops advance.

**Accepted when**: the loop above works in a live session and tests cover advance, parent gating, boundary stop. There is no session-start reminder; the only built-in hook notice is the book-changed reminder.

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

### R3 — built-in reminder hooks (delivered 0.3.1; usage/stats/void reminders removed 0.4.3)

No blocking, and no executables. Hooks register on a point (`step` or `tool`); each hook owns its predicate and renderer, and the evaluator runs every hook on that point once per step boundary, merging matched notices into one user-role message with a cooldown (`DSH_TREE_HOOK_COOLDOWN_STEPS`, default 20). The only built-in hook is **book changed outside the plugin** — the tree-book fingerprint differs from the hash in the session snapshot → one notice suggesting `plan_status` and `plan_refresh`. `DSH_TREE_HOOKS=0` disables hooks. Statistics, usage fallback, cost budgets and `plan_stats_void` were removed: they depended on a measurement apparatus that was never exercised in real sessions.

**Accepted when**: the cooldown blocks a duplicate; an externally changed book produces one notice; no trigger mutates the plan or blocks a completion; hooks are off with `DSH_TREE_HOOKS=0`.

### R4 — write-back and bloat control (planned)

`plan_writeback` appends distilled method to a book node after three checks (works in another project? already in the book? method vs project fact?), committing to git. Hard per-node character cap while the tree is small; beyond a size threshold it degrades to a warning so the agent calibrates granularity from existing nodes.

**Accepted when**: write-back round-trips through the book with a git commit; project facts are rejected; oversized nodes warn instead of truncating silently.

### R5 — conditional text (removed 0.4.3)

Conditional `#if` text, domain-key declarations and `plan_conditions` were implemented in private 0.4.1 and removed in 0.4.3. Reason: putting session-dependent information into static book templates made the feature neither guidance nor a memory system; session-specific facts belong in plan nodes, session state, or handover documents. The book is guidance only. This section is kept so the decision is not re-litigated.

### R7 — session persistence and branch inheritance (implemented 2026-12-03, SQLite 2026-12-04)

**Same-session recovery.** Plans live in SQLite (`DSH_TREE_DB`, default `~/.dsh/tree-plan/tree-plan.db`) and are restored after a plugin reload or crash of the same session. `DSH_TREE_STORE=json` restores the previous file-snapshot behavior. It is cache, not a document; a new session starts from the book; restore is strictly keyed by session id.

**Branch inheritance.** A seeded (forked) session inherits automatically when the fork's inherited message prefix contains a saved snapshot's fingerprint: snapshots store the last few message ids of their session; the child searches the inherited prefix for a contiguous run, the longest match wins, and no match starts from the book. The copy records `inheritedFrom.auto`, recomputes `⚠stale`, and `plan_reset` can discard it. The match reads DSH's deprecated synchronous event API; if that API is unavailable the auto path does not run (no guessing) and the session starts from the book. There is no explicit cross-session copy tool. No DSH host change; no reading of other plugins' databases; no time-window heuristic.

Accepted when: reload restores done/cursor; a missing/corrupt snapshot falls back to the book; a matching fingerprint copies done/cursor and provenance; a non-matching/throwing prefix starts empty; no cross-session merge happens implicitly.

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

## Storage (implemented) and removed directions

- **Book stays git.** Method trees remain plain-text git files: reviewable, diffable, rollback-able.
- **Session-side data in SQLite.** Plans and fork lineage live in `~/.dsh/tree-plan/tree-plan.db` (`node:sqlite`, no native dependency); the DB is derived cache, never the authority. `DSH_TREE_STORE=json` keeps the JSON snapshot fallback.
- **Removed in 0.4.3 (deliberate non-goals):** domain candidate pools and promotion records; per-node statistics, usage fallback and cost budgets; conditional text and domain-key declarations; controlled documents. Rationale: these depended on mechanisms that were not exercised in real use or mixed session facts into the book. Git history preserves the implementation if the direction is revisited.

## Change log

See `CHANGELOG.md`; it is the single history for the plugin.
