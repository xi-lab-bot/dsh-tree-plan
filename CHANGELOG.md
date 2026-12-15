# Changelog

All notable changes to `dsh-tree-plan`. The public repo ships one release commit
per version; the private work repo keeps the full history.

## [0.5.0] (2026-12-15)

First public release since 0.4.0. It ships the 0.4.3 line under the public
minor-version rule; the functional changes are listed under [0.4.3] below.

### Changed
- Public release of the seven-tool Tree Plan: statistics, conditional text,
  domain tools, the inheritance tool, the next-hint option, and `plan_books` are
  removed; book trees are listed by `plan_load` with no argument.
- Release documentation cleanups: corrected the storage-mode variable name and
  dropped the obsolete `stats` example key.

## [0.4.3] (private dogfood; released as 0.5.0)

### Removed
- Statistics and measurement machinery: node stats sidecar, token/round
  attribution, `difficulty`, `plan_stats_void`, the cost-budget hook, the DB-size
  hook, and the usage fallback reminder. The budget hook never fired on real work
  (it needed a stored mean) and the mechanism saw no real use.
- `plan_inherit`, the conditional-text filter (`#if`, `plan_conditions`,
  `lib/conditions.js`, domain-key declarations and session values), the
  `nextHint` option (`lib/next.js`), and `DSH_TREE_ALLOW_COMPLETE_UNEXPANDED`.
  Conditional text mixed session-specific facts into static book guidance; it is
  not part of the contract anymore.
- Domain tools (`plan_domain_save`/`plan_domain_load`/`plan_promote`) and the
  domain tables/provenance in storage.
- `plan_books` (merged into `plan_load`: no argument lists the book trees).

### Changed
- Tools are now seven: `plan_status`, `plan_complete`, `plan_goto`, `plan_cursor`,
  `plan_load`, `plan_refresh`, `plan_reset`.
- Storage schema keeps `sessions`, `plans`, `plan_archive`, `lineage`, `meta`;
  statistics/domain tables are no longer created.
- Hooks keep only the pluggable `step`/`tool` framework and the book-changed notice.
- Tests: 48 (removed conditions/next/inherit/stats/domain cases).

## [0.4.2] (unreleased — private, dogfood)

### Removed
- Controlled documents (R8) are withdrawn before release: a node-level `docs:`
  pointer needs manual project-specific binding inside a generic book, which is
  the usability problem the feature meant to solve. Git keeps the implementation
  (`git revert e4ec651` restores it); the reminder is better served by plain book
  text. Conditional text (R5) is unaffected.

## [0.4.1] (unreleased — private, dogfood)

This private dogfood version introduced conditional text (R5) and the domain
tools. Those were removed again in 0.4.3; the subsequent public release is 0.5.0.

### Added
- Conditional text (R5): line-based `#if <expr>` … `#endif` blocks in node
  text, filtered against session context. Declarations live in domain trees
  (`plan_domain_save conditions=...`, registered by `plan_domain_load`);
  values are session-scoped (profile file via `DSH_TREE_CONDITIONS_FILE`,
  overridden by `plan_conditions`). Undeclared/conflicting keys fail hidden;
  unbalanced blocks fail closed. Conditional text does not count toward the
  hard node limit; the doctor warns when it is unusually long.
- `plan_conditions` tool: list declarations/values/uses, set/unset values.
- Tests: `test/conditions.test.mjs` (13 cases; 78 total).

## [0.4.0] (2026-12-10)

Versioning: private repo uses patch versions (`0.4.1`, `0.4.2`, …); a public
release bumps the minor version (`0.5.0`).

### Added
- Failure posture documented in README: registration fail-open, storage quarantine,
  book errors, rollback steps.

### Fixed
- A corrupt SQLite database is now moved to `tree-plan.db.corrupt-<timestamp>`
  (never deleted), the plugin falls back to JSON snapshots, and `plan_status`
  reports the fallback once per process.
- Test: corrupt DB quarantine + JSON fallback (65 tests).

## [0.3.18]

### Changed
- `plan_books` is now two-level: without a tree id it lists the compact catalog
  (id + title + trigger clipped to 80 chars); with a tree id it shows that book's
  title, full trigger and top-level section titles. This keeps cold-start
  discovery cheap (13 books ≈ 1.3k chars instead of 3k).

### Fixed
- `plan_books` registered inside `apply()` — the previous placement ran at import
  time and crashed with `ReferenceError: ctx is not defined` on enable.

## [0.3.17]

### Added
- `plan_books` catalog for cold-start discovery (book id, title, trigger), so a
  new or member session can decide whether a book matches the task.

## [0.3.16]

### Added
- `plan_stats_void [node] [count] --reason`: declare a mis-attributed stretch
  void — resets the pending stretch and (for a completed node) removes the last
  recorded samples; append-only audit row. Nothing is silently rewritten.
- Per-book `stats` opt-in (default off; `software-build` and `debugging` on). The
  budget hook only evaluates expanded nodes from stats-enabled books, so it does
  not become noise on guidance-only books.
- Difficulty EWMA updated on every plan write, not only on completion.

### Changed
- Usage fallback: one gentle hint after `DSH_TREE_USAGE_WARN_TURNS` (default 10)
  turns without any `plan_*` call; any plan call resets the stretch. This is
  book-agnostic and separate from budget statistics.

## [0.3.15]

### Added
- Cockpit: when more than one cursor exists, `plan_status` appends one title line
  per cursor (active marked, task boundary noted). The sidebar's "完整树" remains
  the single visual view.
- "Shown is read": only full, untruncated guidance counts as read; a tree/is-read
  theorem is documented in `docs/design.md`.

## [0.3.14]

### Changed
- One behavioural session-start mechanism: the usage fallback. Dropped the
  protocol "First action" imperative and the saved-plan condition; fresh, forked
  and reloaded sessions all behave the same way.

## [0.3.13]

### Fixed
- Completion gate: a parent completes once every child's guidance text has been
  read (expanded in any cursor), not when the children are done.
- `plan_cursor shelve` with no cursor renders a one-line status instead of a
  baseline-only tree.

## [0.3.12]

### Added
- Adoption reminder (configurable steps) and a tidier sidebar header.

## [0.3.11]

### Added
- `plan_domain_save` / `plan_domain_load` / `plan_promote`: de-project-ized
  candidate trees with per-node provenance and an append-only promotion audit.

## [0.3.10]

### Added
- Domain tree schema v2: domain trees + promotion edges + provenance rows.

## [0.3.9]

### Added
- DB-size reminder hook (book-size parity notice).

## [0.3.8]

### Fixed
- Sidebar endpoint falls back to the saved plan when session memory is empty.

## [0.3.7]

### Fixed
- Skip the session-start reminder when a saved plan already exists.

## [0.3.6]

### Fixed
- Keep the message-id fingerprint when migrating a legacy JSON snapshot, so fork
  inheritance still works after upgrading storage.

## [0.3.5]

### Added
- First behavioural session-start reminder (configurable step count).

## [0.3.4]

### Added
- SQLite storage for plans, stats and lineage (`~/.dsh/tree-plan/tree-plan.db`),
  with JSON fallback and one-time import of legacy snapshots.
- Retention policy: keep forever; size notice via hook.

## [0.3.3]

### Added
- Pluggable hook registry (`step` / `tool` points); built-in budget, book-change
  and long-turn reminders register through it.

## [0.3.2]

### Changed
- Removed the single-turn wall-clock reminder; kept budget and book-change
  predicates.

## [0.3.1]

### Added
- Built-in reminder hooks (budget, long turn, book change) and a per-node stats
  sidecar under `lib/`.

## [0.3.0]

### Added
- First public release: tree-shaped execution plan, guidance at the step,
  completion gates, reusable git-managed book, fork inheritance by message-id
  fingerprints, sidebar panel (`sidebarRightTabs`), bilingual books, read-only
  state endpoint.
