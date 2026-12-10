# Storage design: session data in SQLite (proposal)

Status: proposed 2026-12-04; storage implemented 0.3.4 (plans, stats, lineage); domain/provenance layer 0.3.10 (domain_trees + promotions, per-node provenance); `plan_books` catalog 0.3.17–0.3.18; per-book `stats` opt-in 0.3.16. Book stays in git.

## 1. What must be stored

| Data | Shape | Read/write pattern | Lifetime |
|---|---|---|---|
| Session plan (tree + cursors + done + difficulty + hook state) | one JSON document per session | read once at open; write once per tool call | forever (no time-based deletion) |
| Node statistics | per (tree, node): samples, mean tokens, mean rounds | read frequently (budget), write per completion | long-lived |
| Lineage (fork/branch) | session -> parent, fingerprint of inherited prefix | write on session start; read on seeded start | long-lived |
| Domain notes / candidates | per domain scope, with provenance | write at task end; read during distillation | until promoted/archived |
| Promotion records | domain node -> global node, decision, evidence | write on distillation; read for audit | permanent |
| Hook events (optional) | recent triggers | append; read for debugging | short (TTL) |

Constraints: single machine, one human, multiple sessions in one DSH process; Windows and Linux; no network; plugin must install without a native build; the book is the durable authority and must never depend on the DB.

## 2. Principles

1. **Book is truth.** Global method trees stay plain-text git files. The DB is derived/session data and can be rebuilt or discarded without losing the book.
2. **One file.** `~/.dsh/tree-plan/tree-plan.db`, WAL mode, one writer at a time (SQLite handles locking). No background daemons.
3. **Transaction = tool call.** Every plan mutation and its stats update commit atomically; a crash leaves the previous consistent state.
4. **Schema versioned.** `meta.schema_version`; migrations run at open; a newer schema is refused with a clear message rather than guessed.
5. **No automatic deletion.** Plans are kept forever; growth is surfaced as a reminder (size/latency), never as a silent TTL purge. Time is an unreliable proxy for relevance in human+agent work.

## 3. Schema (v1)

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,
  parent_id     TEXT,
  cwd           TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL
);

CREATE TABLE plans (
  session_id    TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  rev           INTEGER NOT NULL,
  tree_json     TEXT NOT NULL,
  cursors_json  TEXT NOT NULL,
  difficulty    REAL NOT NULL DEFAULT 1.0,
  hook_json     TEXT NOT NULL DEFAULT '{}',
  updated_at    INTEGER NOT NULL
);

CREATE TABLE node_stats (
  tree          TEXT NOT NULL,
  node_id       TEXT NOT NULL,
  samples       INTEGER NOT NULL DEFAULT 0,
  mean_tokens   REAL NOT NULL DEFAULT 0,
  mean_rounds   REAL NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (tree, node_id)
);

CREATE TABLE lineage (
  session_id    TEXT NOT NULL,
  fingerprint   TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX lineage_fp ON lineage(fingerprint);

CREATE TABLE books (
  tree          TEXT PRIMARY KEY,
  name          TEXT,
  scope         TEXT NOT NULL DEFAULT 'global',
  source        TEXT,
  fingerprint   TEXT,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE domain_trees (
  id            TEXT PRIMARY KEY,
  scope         TEXT NOT NULL,            -- session | project | person
  name          TEXT,
  tree_json     TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE promotions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  domain_session TEXT, domain_tree TEXT, domain_node TEXT,
  global_tree   TEXT, global_node TEXT,
  decision      TEXT NOT NULL,
  evidence      TEXT,
  created_at    INTEGER NOT NULL
);
```

JSON blobs for `tree_json`/`cursors_json`: the plan is read and written as one unit per tool call; a normalized node table would add joins and partial-write risk without any query need. Statistics, lineage and promotions are the data we query, so they are rows.

## 4. Why not the alternatives

- **JSON files (current 0.3.x):** atomic rename is fine at one session, but concurrent sessions overwrite, no index for lineage, scattered files (`sessions/*.json`, `*.stats.json`, `.old`), and no transaction across plan + stats.
- **Fully relational nodes:** every completion would update a row and every view would join; no requirement queries nodes individually; migration cost high.
- **KV store:** no SQL for "sessions with done nodes in tree X" or stats aggregation.
- **Another plugin's database:** coupling, versioning, portability risk.

## 5. Forward simulation

**Week 1.** ~50 sessions; `plans` tens of KB, `node_stats` a few hundred rows; file < 2 MB. Tool calls pay one commit; view latency unchanged. Restarts become invisible. Fork inheritance becomes a single indexed query instead of a directory scan.

**Month 1.** ~500 sessions; plans grow to ~5–20 MB and are kept (no TTL: with human+agent collaboration, wall-clock time is not a reliable relevance proxy; automatic deletion was rejected). The plugin watches its own footprint: when the DB passes a size threshold (e.g. 200 MB) or an open takes noticeably long, it emits one `db_size` notice suggesting export/archive — a reminder, not a cleanup. DB backup = copy one file. First schema migration will likely appear (e.g., a `scope` column on books); migration at open is a few lines.

**Year 1.** ~5k sessions, stats maybe 50k rows, DB tens of MB (hundreds if never archived); SQLite still instant for per-session reads, and growth is visible through the size notice rather than silent.

**Concurrency.** Two DSH windows in one profile share one DB; WAL serializes writes; on busy/locked the tool continues with in-memory state and retries persistence on the next call, so a storage hiccup never breaks the plan. Multi-host has separate DBs; lineage across hosts is not attempted.

**What gets better:** stats stop losing updates, so the budget reminder becomes trustworthy; domain candidates and promotions gain a queryable audit trail; cleanup is a `DELETE`, not archaeology; the plugin's footprint is one file.

**What gets riskier:** the DB can become a shadow document (hand edits). Mitigations: no UI writes, read-only panel access, `db_export` to JSON, and the rule that nothing in the DB is required to read the book. Corruption is recoverable by deleting the DB (lose session recovery, not the book).

## 6. Migration from 0.3.x

On first open: read `~/.dsh/tree-plan/sessions/*.json` + `*.stats.json`, insert rows, rename the old directory to `sessions.bak-<date>` (kept one release, then deleted). If `node:sqlite` is unavailable (old Node), fall back to JSON and log one notice — degrade, never fail.

## 7. Decisions and remaining questions

1. **Retention: forever.** Time-based deletion rejected; growth handled by a size/latency notice suggesting export/archive.
2. **One DB with `scope`.** Domain/session rows live in the same file; per-project DB files would reintroduce scatter.
3. **Engine: built-in `node:sqlite` first, no network download.** This mirrors the strongest ecosystem precedent: billion-context resolves built-in `node:sqlite` (Node >= 22.5) first, then a host-provided `better-sqlite3`, then an optional self-download, with MySQL as a separate backend. For tree-plan v1: use `node:sqlite`; if unavailable, fall back to the 0.3.x JSON snapshots and log one notice. A host `better-sqlite3` adapter can be added behind the same storage interface; no self-download.
