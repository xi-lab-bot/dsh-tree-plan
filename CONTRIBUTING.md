# Contributing

Thanks for trying the tree plan. Small, focused changes with evidence are the
easiest to review.

## Development

```bash
git clone <this repo> && cd dsh-tree-plan
node --version          # >= 22.19
npm test                # node --test test/*.test.mjs
npm run check           # syntax check for the entry points
npm run doctor          # validate examples/books
```

There is no build step and no runtime dependency; the plugin is ESM loaded by
DSH. Node's built-in test runner is the only framework.

## What to change where

- `index.js` — host-side tool registration, protocol text, endpoint, lifecycle.
- `lib/state.js` — plan state: nodes, cursors, completion rules, snapshots.
- `lib/view.js` — what gets injected; keep it deterministic and budgeted.
- `lib/book.js` — read-only book loading; errors must name the file.
- `client.js` — the sidebar panel (web platform bundle).
- `examples/books/` — starter trees; see `docs/sources.md` for provenance rules.

## Pull requests

1. Work on a branch in the private work repository; keep the public release
   repository append-only (one commit per release).
2. Run `npm test` and `npm run doctor`; paste the commands and results in the
   PR description.
3. For behaviour changes, update `docs/design.md` and the acceptance section in
   `docs/requirements-and-acceptance.md`; for book changes, update
   `docs/sources.md`.
4. Do not add telemetry, network calls, hooks or background jobs without an
   explicit design discussion.
5. Keep commits focused; conventional-ish subjects (`feat:`, `fix:`, `docs:`)
   are appreciated but not enforced.

## Book contributions

A book is a reusable, project-independent method tree. Rules: one fact per
node; texts short enough to read at the step; ids short and stable; no project
names, paths, versions or people; bilingual fields optional but paired
(`title` + `title_zh`). Run the doctor before sending.

## Release checklist (maintainers)

```
npm test && npm run doctor && npm run check
```
then export to the public repo, run the release gate, tag `vX.Y.Z`, write the
release notes from `CHANGELOG.md`, push, and confirm CI is green.
