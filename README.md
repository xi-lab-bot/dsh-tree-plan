# dsh-tree-plan

A tree-structured execution plan plugin for [DSH](https://github.com/deepseek-ai/dsh) (DeepSeek Harness).

Instead of a flat todo list, an agent works through a **tree of guidance**: each node carries the instructions for one step, and may carry child steps or reusable subtrees. The agent marks a node complete; the cursor advances automatically. Guidance arrives where it is consumed, not as a wall of prose at session start.

```
root
├─ understand the request
│  ├─ restate the goal
│  ├─ name unknowns and assumptions
│  └─ pick task type + smallest output
├─ explore the environment
├─ align with the user
└─ load a subtree        ← reusable trees live in a git-managed "tree book"
```

## Why

Long-running agent work fails in predictable ways: the agent skips alignment, forgets the acceptance criteria, or re-derives the same method every session. Prompt files and skills help, but they are either always-on (context bloat) or must be recalled by the model (unreliable). A tree makes guidance **positional**: the current step's text is in context, siblings are visible, and completion is a tool call that moves the cursor.

## Status

Early but usable. The core is deliberately small:

- one live tree per session, kept **in memory** (a plan is a working aid, not a document);
- nodes with optional children; a node with children is a step, a leaf is guidance;
- `plan_complete` supports single-node and batch completion (leaf → parent), and advances the cursor;
- multiple cursors per tree (create, activate, shelve, delete) for parallel branches;
- reusable trees loaded from a git-managed **tree book** (`~/.dsh/tree-book/trees/*.json`);
- a static protocol section injected into the system prompt, so the context prefix stays cache-stable; views are returned as tool results at the tail;
- a read-only sidebar panel (R2) showing exactly what is injected, plus the live tree/cursors/books;
- bilingual books with independent agent and user languages (`DSH_TREE_AGENT_LANG`, `DSH_TREE_USER_LANG`);
- usage fallback (10 turns without a plan tool, configurable), and automatic plan inheritance for fork/branch sessions (message-id fingerprint, no host changes);
- `npm run doctor` to validate book trees (shape, ids, bilingual fields, internal refs).

Built-in reminders (0.3.18): a usage fallback (10 turns without a plan call → one gentle hint) and a cost-budget hook that only applies to books marked `stats: true` (currently `software-build` and `debugging`). `plan_stats_void` declares a mis-attributed stretch void (pending stretch + optional recorded samples; append-only audit). Text only, never blocking; hooks are pluggable on `step` / `tool` points (`registerHook`). Not implemented yet: executable hooks, write-back of distilled experience into the book, conditional text filtering, compression-aware views. See `docs/requirements-and-acceptance.md` for the phased requirements and `docs/design.md` for the mechanism.

## Failure posture and rollback

The plugin is fail-open by design: a missing DSH surface degrades one feature, it
never corrupts plan state.

- **Registration** — tools always register. The sidebar endpoint and the system
  prompt section are guarded by `ctx.inject`; if `webServer` or `systemPrompt` is
  absent (or removed by a future DSH), the panel/protocol is skipped and the rest
  keeps working.
- **Storage** — if `~/.dsh/tree-plan/tree-plan.db` is corrupt, it is moved to
  `tree-plan.db.corrupt-<timestamp>` (never deleted), `plan_status` reports the
  fallback, and snapshots continue in JSON. If `node:sqlite` is unavailable, the
  plugin starts in JSON mode silently (`DSH_TREE_STORAGE=json` forces it).
- **Book** — an invalid or missing tree never crashes a session: `plan_load`
  returns an error with the tree name, `plan_refresh` re-reads text from the book
  and keeps structure/done/cursors.
- **Rollback** — `dsh plugin remove` then install the previous version tarball;
  the book is plain git (`~/.dsh/tree-book`), session snapshots are under
  `~/.dsh/tree-plan/sessions/`, and a newer database can be quarantined by
  starting with `DSH_TREE_STORAGE=json` if a downgrade refuses the schema.

## Compatibility

- **DSH**: tested on `0.2.2-rc.1`. The plugin only uses public surfaces (`tools`, `systemPrompt`, `agent/pre-step`, `webServer`, client `sidebarRightTabs`/`slots`). Later RCs (rc.2–rc.5) are known to have an identical session layer but were not individually started against this plugin.
- **Node**: `>=22.19.0` (uses `node --test`, modern ESM).
- **Hosts**: the sidebar panel is a web-platform client bundle; the CLI/headless surfaces get the tools but not the panel.
- If a future DSH removes a surface the plugin relies on, the plugin fails to register its tools rather than corrupting state; see `SECURITY.md` for the trust model.

## Book sources and licensing

`examples/books/` contains three kinds of trees:

- authored for this plugin: `root` (the required session scaffold);
- digests of [obra/superpowers](https://github.com/obra/superpowers) v6.1.1 (MIT): `requirements`, `planning`, `tdd`, `verification`, `debugging`, `code-review`;
- translated variants (`title_zh`/`text_zh`) of the same nodes.

`software-build` and `task-dispatch` are the maintainer's private working books; they are not shipped here. Copy `root.json` plus whichever digests fit your work.

The exact source file and pinned version for each book are listed in [`docs/sources.md`](docs/sources.md). The digests are short summaries for guidance, not copies of the upstream text; if upstream changes materially, the book should be re-read rather than patched blindly. All content in this repository is MIT-licensed unless a file says otherwise.

## FAQ

**The Tree Plan tab is missing after installing/upgrading.** Refresh the page once; client bundles load at page start. If the tab exists but is empty, call `plan_status` (the panel shows a clear empty state before the first plan).

**`No tree "x" in the book`.** The book is `~/.dsh/tree-book/trees/`; copy starter books from `examples/books/` or set `DSH_TREE_BOOK`. The error lists loadable trees.

**A book JSON is broken.** `plan_load` reports `is not valid JSON` or `invalid shape` with the file path; run `npm run doctor` (or `node scripts/doctor.js --dir <trees-dir>`) to see every problem at once.

**Fork inheritance did not happen.** Only seeded sessions inherit, and only when the fork's inherited messages match a saved snapshot's last message ids (a plain restart starts empty). Use `plan_inherit <source-session-id>` explicitly; if the deprecated event-read API is missing, the plugin deliberately does not guess.

**Where is the plan stored?** In memory; a per-session recovery snapshot exists at `~/.dsh/tree-plan/sessions/<session>.json` (override with `DSH_TREE_STATE_DIR`). It is a cache for reloads, not a document: `plan_reset` discards it and archives the previous file as `.old`.

## Sidebar panel

A read-only **Tree Plan** tab in the right sidebar shows two groups of information:

1. **What the plugin injects into the agent context** — the fixed protocol section placed in the system prompt, and the tool-result view the agent reads. Both are shown verbatim with character counts, so you can see exactly what is being sent and where.
2. **The live plan state** — the full tree, structure first, with node ids, ✓ marks, cursor markers (`←c1(current)`) and each leaf's guidance text inline; then the book trees. The tree itself marks every cursor, so there is no separate cursor list.

The tab reads the host's authoritative per-session state via `GET /tree-plan/state?session=<id>&lang=<zh|en>` — not the chat transcript — so it stays correct with multiple cursors and does not depend on the last tool call. It refreshes every 2s, shows a clear empty state before the first `plan_status`, and has a 中/EN toggle that is independent from the language the agent reads (`DSH_TREE_AGENT_LANG`). Editing the plan from the UI is deliberately not part of this version.

## Install

This repository is a DSH plugin bundle (no build step; ESM).

```bash
# from this directory
npm test
```

Install it with the DSH plugin CLI (npm package once published; a local checkout works today):

```bash
dsh plugin --profile <your-profile> add dsh-tree-plan
dsh plugin --profile <your-profile> add /path/to/dsh-tree-plan   # local checkout
```

Then start (or restart) a session. The plugin injects a `tree-plan:protocol` system-prompt section and registers the tools below.

### Tree book

The book is a plain folder of JSON trees, meant to be versioned with git:

```
~/.dsh/tree-book/
└─ trees/
   ├─ root.json          # session scaffold, loaded at start (required)
   ├─ requirements.json  # guidance, loaded on demand
   ├─ planning.json
   ├─ verification.json
   └─ ...
```

- Set `DSH_TREE_BOOK` to use a different book location.
- `root.json` must exist when a session starts; a missing root raises a clear error.
- Starter books live in [`examples/books/`](examples/books/); copy them to `~/.dsh/tree-book/trees/` to try the plugin. They are English digests of widely used skills with Chinese variants (`title_zh`/`text_zh`), so the same tree reads in either language - see [`docs/sources.md`](docs/sources.md) for what was taken from where.
- The plan's session state is not persisted: reloading the plugin (or restarting DSH) starts a fresh tree. The book is the durable part.

## Session state and recovery

The plan lives in the session, not in a document. To survive a plugin reload or a crash of the same session, a snapshot is written to `~/.dsh/tree-plan/sessions/<session-id>.json` (override with `DSH_TREE_STATE_DIR`). Restore is strictly per session id: a new session normally starts from the book, and a restored plan marks loaded-subtree nodes that no longer exist in the book as `⚠stale`. Seeded (forked) sessions are the one exception, see below. `plan_reset` discards the session plan and its snapshot, then rebuilds from the book root. Snapshots are cache, never a second source of truth, and never merged across sessions.

**Branch/fork sessions.** A seeded session (DSH fork/branch) gets no parent id from the host header. Auto-inheritance matches **content, not time**: each snapshot stores a fingerprint (the last few message ids of its session); at the first tool call a seeded session reads the messages inherited from its fork prefix and looks for a snapshot whose fingerprint appears there as a contiguous run. The longest match wins; no match means the session starts from the book. The copy records `inheritedFrom.auto` and recomputes `⚠stale`; disable the whole feature with `DSH_TREE_AUTO_INHERIT=0`.

This uses DSH's synchronous session-event read, which is marked deprecated. If that API is missing or throws, auto-inheritance is skipped entirely - it never falls back to guessing; use `plan_inherit <source-session-id>` explicitly instead (it refuses to replace a plan with done nodes unless you pass `force:true`). Inheritance is always the latest saved state; there is no per-turn history to restore a historical branch point.

## SQLite storage

Session-side data (plans, per-node statistics, fork lineage) is stored in one SQLite database at `~/.dsh/tree-plan/tree-plan.db` (override with `DSH_TREE_DB`). The tree book stays plain-text git; the database is session/derived data and can be deleted without losing the book. Plans are kept forever; the plugin warns when the file grows large instead of deleting anything.

`DSH_TREE_STORE=json` opts back into the 0.3.x JSON snapshots. If `node:sqlite` is unavailable, the plugin falls back to JSON automatically (one warning).

## Configuration

All settings are environment variables, read at plugin load; defaults work with none set.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DSH_TREE_BOOK` | `~/.dsh/tree-book` | Book folder containing `trees/*.json`. |
| `DSH_TREE_VIEW_BUDGET` | `4200` | Max characters of sibling text in a view; the current node's text is never clipped. |
| `DSH_TREE_ALLOW_COMPLETE_UNEXPANDED` | unset (deny) | `1` allows completing a parent whose children were never shown. Intended for narrow automation only. |
| `DSH_TREE_AGENT_LANG` | `en` | Language the agent reads the book guidance in (`en` or `zh`). |
| `DSH_TREE_USER_LANG` | `zh` | Default language of the sidebar panel (`zh` or `en`); the panel has a 中/EN toggle. |
| `DSH_TREE_USAGE_WARN_TURNS` | `10` | Turns without any plan tool before one reminder; any plan call resets it. |
| `DSH_TREE_NEXT_HINT` | unset (off) | `1` adds a "what to do next" hint to tool results and the sidebar. Off by default: the plan should not nudge a free agent. Can also be enabled with `{"nextHint": true}` in `<bookDir>/settings.json`. |

## Docs

- [`docs/concepts.md`](docs/concepts.md) — the six concepts, completion rules, and what was deliberately removed.
- [`docs/boundaries.md`](docs/boundaries.md) — what the tree must not be used for, and what stays free.
- [`docs/design.md`](docs/design.md) — design rationale, acceptance, roadmap (R2 hooks … R5 compression).

## Validate a book

```bash
node scripts/doctor.js --dir examples/books   # repo starter set
node scripts/doctor.js                        # live book (~/.dsh/tree-book/trees)
node scripts/doctor.js --tree root            # one tree
```

Read-only checks: JSON shape, unique ids, no `:` in ids, non-empty titles, bilingual fields, no `done`/`boundary` authored, oversized text warnings. Exit code 1 on errors — suitable for CI or a pre-commit hook.

## Tools

| Tool | Purpose |
| --- | --- |
| `plan_status` | Print the tree view (window around the active cursor): path titles, current node text, steps ahead within a budget; when more than one cursor exists, a one-line-per-cursor cockpit is appended. Call at session start and after every cursor move / completion. |
| `plan_complete` | Complete the active cursor's node. Batch form: `nodes: [leaf, parent, ...]` completes a chain in one call (each target must be the current cursor; the whole batch is rolled back on failure). A parent requires each child's text to have been read at least once (expanded in any cursor) and the node to be expanded; children need not be done. Advances to the next sibling, else ascends to the parent. Stops at a loaded-subtree root (task boundary). |
| `plan_goto` | Move the active cursor to any node without changing completion. |
| `plan_cursor` | Manage cursors: `new` (create shelved), `delete`, `activate` (one at a time), `shelve`. |
| `plan_load` | Load a reusable tree from the book under a node (default: active cursor's node). The loaded root becomes a task boundary; the cursor does not enter it automatically. |
| `plan_books` | Cold-start discovery: no arg lists the compact catalog (id + title + clipped trigger); a tree id returns that book's trigger and top-level sections. |
| `plan_inherit` | Copy another session's last saved plan (fork/branch aid); refuses to overwrite a plan with done nodes unless `force:true`. |
| `plan_stats_void` | Declare a mis-attributed stretch void (e.g. switched tasks without moving the cursor): resets the pending stretch and optionally removes recorded samples for one node; append-only audit. |
| `plan_domain_save` / `plan_domain_load` / `plan_promote` | Domain candidate pool: save a de-project-ized tree, load it, record merge/reject decisions. SQLite storage required. |

Node ids are the strings shown in `[brackets]` in the view. Titles may repeat; tools address only ids.

## Tree format

```json
{
  "id": "root",
  "name": "root",
  "root": {
    "id": "r",
    "title": "understand the request",
    "text": "Restate the goal in one sentence. List what is unknown...",
    "children": [
      { "id": "r1", "title": "restate the goal", "text": "..." },
      {
        "id": "r2",
        "title": "align with the user",
        "text": "...",
        "children": [
          { "id": "r2a", "title": "acceptance", "text": "..." },
          { "id": "r2b", "title": "user confirms", "text": "..." }
        ]
      }
    ]
  }
}
```

Rules: ids are unique, non-empty, and must not contain `:`; titles are non-empty. The view reveals a node's children when the cursor reaches it; completing a node with children requires each child's text to have been read at least once and the node to be expanded (children need not be done).

## Design notes

- **Guidance is positional, not retrievable.** The protocol tells the agent to call `plan_status`; the returned view is the guidance. No extra prompt text per step, so the cacheable prefix is stable.
- **The tree is not a project-management tool.** It is the agent's own working plan; task cards, DAGs and delivery tracking stay in the team's own system.
- **Book = reusable, project-independent.** Project facts belong in project docs. Subtrees loaded from the book are session clones; the book is read-only at runtime. Write-back is deferred (roadmap).
- **Completion is gated.** A step with children cannot be marked done before its children; a loaded subtree boundary stops automatic advance so parallel tasks never bleed into each other.

## Boundaries (enforced)

The plugin enforces a handful of hard limits, each preventing a concrete mistake: no accidental tree deletion, no completing an unexpanded parent, no auto-advance across a loaded subtree, no duplicate loads, no unread steps, no runtime book edits. The full list — with the specific failure each limit prevents — is in [docs/boundaries.md](docs/boundaries.md). Everything else is free: order, granularity, cursors, pace, and which trees to load.

## Development

```bash
node --test test/state.test.mjs   # unit tests
node --check index.js             # syntax
```

Requirements: Node.js >= 22.19, DSH with the plugin tools API (`@deepseek-ai/dsh-tools` peer).

## Privacy

The plugin makes **no network requests**: no telemetry, no update check, no automatic feedback. Any diagnostic report is generated locally and submitted by the user.

## Feedback

Bugs and opinions are both welcome. See [docs/feedback.md](docs/feedback.md); nothing is uploaded automatically. The issue templates ask you to confirm you reviewed the content before submitting.

## License

MIT — see `LICENSE`.
