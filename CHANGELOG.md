# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-03

First public release after the private work line reached feature completeness.

### Added

- `plan_inherit <source-session-id> [force]`: copy another session's last saved
  plan (fork/branch aid), with an explicit `force` guard.
- Automatic plan inheritance for seeded (fork/branch) sessions: each snapshot
  stores the last few message ids; a seeded session matches its inherited
  prefix against those fingerprints (longest match wins, same working directory
  only). No host changes, no guessing: a missing deprecated read API disables
  inheritance rather than falling back to time heuristics.
- One-shot session-start nudge when a session has no plan and no snapshot.
- `plan_reset`: discard the plan, rebuild from the root book, archive the
  previous snapshot as `<session>.json.old`.
- `npm run doctor` (`scripts/doctor.js`): validate book trees (shape, unique
  ids, bilingual fields, internal message refs).
- Sidebar panel: read-only **Tree Plan** tab showing the injected protocol and
  view, the live tree (ids, ✓, cursor markers), and loadable books; 中/EN
  toggle; visibility-aware polling and remembered open/closed sections.
- Atomic snapshot writes (`.tmp` + rename) and per-session snapshot isolation
  for tests.
- Clear book errors: `is not valid JSON` / `invalid shape` with the file path
  and a pointer to the doctor.
- `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, PR template, compatibility
  matrix, book-source and FAQ sections.

### Changed

- Injected views are a **window over the future**: ancestor titles, past
  siblings as titles only, the current node's full text, future leaves in depth-first
  order with a character budget that cuts only the tail. The sidebar still shows
  the full tree.
- Bilingual books use one structure with `title_zh`/`text_zh` fields; the agent
  and the human can read different languages (`DSH_TREE_AGENT_LANG`,
  `DSH_TREE_USER_LANG`).
- Batch completion (`plan_complete nodes: [...]`) is all-or-nothing; a failed
  batch reloads from disk and reports nothing was saved.
- Completion of a parent requires every child done and expanded; auto-advance
  stops at a loaded subtree boundary.

### Fixed

- Completing the last child no longer skips past its unfinished parent.
- Session reload/restart restores the cursor, done marks and expanded flags from
  the session snapshot.
- The sidebar panel no longer crashes React on the loading/empty/error branches.
- Client bundle boot failure caused by injecting a package name where a service
  short name is required.

## [0.2.4] - 2026-12-03

### Added

- Fingerprint-based fork inheritance (replaced the 0.2.3 time-window
  heuristic, which was not robust).

## [0.2.3] - 2026-12-03

### Added

- Seeded-session auto-inheritance via same-cwd snapshots within a 2-minute
  window (later replaced by fingerprints in 0.2.4).

### Removed

- The same-window heuristic in 0.2.4, with the reason recorded in the design
  notes.

## [0.2.2] - 2026-12-03

### Added

- One-shot session-start nudge; imperative first protocol line; clearer
  completion-gate error.
- `plan_reset` archive and atomic snapshot writes.

## [0.2.1] - 2026-12-02

### Added

- Tree-first sidebar panel, bilingual books, `doctor`, and the windowed view.
- `plan_load` from book-only trees; loaded subtree roots become boundaries.

## [0.2.0] - 2026-12-02

First public tag: session tree, node guidance, completion gates, book loading,
cursors, and the read-only sidebar panel.

## [0.1.0] - 2026-12-01

Initial MVP: one session tree, `plan_status` / `plan_complete` / `plan_goto` /
`plan_cursor` / `plan_load`, book format, and the static protocol section.
