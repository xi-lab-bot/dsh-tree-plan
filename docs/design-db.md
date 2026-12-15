# Storage design: session data in SQLite

Status: implemented (schema v2). Session-side data lives in one SQLite database;
the tree book stays plain-text git and is the durable authority.

## What is stored

| Table | Holds |
|---|---|
| `meta` | schema version |
| `sessions` | session id, cwd, created/last-seen time |
| `plans` | one row per session: tree JSON, cursors JSON, rev, difficulty, hook state |
| `plan_archive` | previous plan payloads discarded by `plan_reset` |
| `lineage` | session fingerprints (last message ids) for fork inheritance |

These five tables are what `lib/storage.js` creates. `plans` is keyed by session id
and rewritten per plan write; `plan_archive` is append-only; `lineage` is append-only
and only read for seeded (forked) sessions.

## Principles

1. **Book is truth.** Method trees stay plain-text git files. The database is
   session data and can be deleted without losing the book.
2. **One file.** `~/.dsh/tree-plan/tree-plan.db`, WAL mode, no background daemons.
3. **Transaction = tool call.** A plan write commits once; a crash leaves the
   previous consistent state, and a corrupt file is moved aside (never deleted)
   before the JSON fallback takes over.
4. **Schema versioned.** `meta.schema_version`; a newer schema is refused with a
   clear message rather than guessed.
5. **No automatic deletion.** Plans are kept; growth is surfaced as a notice, not
   a silent TTL purge.

## Why not the alternatives

- **JSON files:** atomic rename works for one session, but concurrent sessions
  overwrite and there is no index for fork lineage. Kept as the `DSH_TREE_STORE=json`
  fallback (and for read-only file browsing).
- **Fully relational nodes:** every completion would update rows and every view
  would join; the plan is read as one tree document, so the tree is stored as JSON.
- **KV store:** no SQL for lineage lookup and no multi-table transaction.
- **Another plugin's database:** coupling and portability risk.

## Forward notes

Plans grow with sessions; when the file passes a size threshold the plugin should
remind the user to archive/export (a notice, not a cleanup). Backup is copying one
file. Multi-host setups have separate databases; lineage across hosts is not
attempted.
