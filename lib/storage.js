// SQLite storage for session-side data (plans and fork lineage).
// The book remains the authority; this database is derived/session data.
// Falls back to the JSON snapshot path when no database is configured or when
// node:sqlite is unavailable.

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
const SCHEMA_VERSION = 2;

let store = null; // active store or null for the JSON fallback

function loadSqlite() {
  try {
    // Node >= 22.5 exposes node:sqlite. It prints an ExperimentalWarning on some
    // versions; that is acceptable for this plugin.
    return require('node:sqlite');
  } catch {
    return null;
  }
}

function openDb(path) {
  const sqlite = loadSqlite();
  if (sqlite === null || typeof sqlite.DatabaseSync !== 'function') {
    throw new Error('node:sqlite is not available in this Node runtime');
  }
  mkdirSync(dirname(path), { recursive: true });
  const db = new sqlite.DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, parent_id TEXT, cwd TEXT NOT NULL,
      created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plans (
      session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      rev INTEGER NOT NULL, tree_json TEXT NOT NULL, cursors_json TEXT NOT NULL,
      difficulty REAL NOT NULL DEFAULT 1.0, hook_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plan_archive (
      id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL,
      archived_at INTEGER NOT NULL, payload_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lineage (
      session_id TEXT NOT NULL, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lineage_fp ON lineage(fingerprint);
  `);
  const current = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version');
  if (current === undefined) {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema_version', String(SCHEMA_VERSION));
  } else if (Number(current.value) > SCHEMA_VERSION) {
    throw new Error(`storage schema v${current.value} is newer than this plugin (v${SCHEMA_VERSION})`);
  }
  return db;
}

function subsequenceIndex(haystack, needle) {
  if (needle.length === 0) return -1;
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function createStore(path) {
  const db = openDb(path);
  const q = {
    getPlan: db.prepare('SELECT p.rev, p.tree_json, p.cursors_json, p.difficulty, p.hook_json, s.cwd FROM plans p JOIN sessions s ON s.id = p.session_id WHERE p.session_id = ?'),
    touchSession: db.prepare('INSERT INTO sessions (id, cwd, created_at, last_seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET cwd = excluded.cwd, last_seen_at = excluded.last_seen_at'),
    upsertPlan: db.prepare('INSERT INTO plans (session_id, rev, tree_json, cursors_json, difficulty, hook_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET rev = excluded.rev, tree_json = excluded.tree_json, cursors_json = excluded.cursors_json, difficulty = excluded.difficulty, hook_json = excluded.hook_json, updated_at = excluded.updated_at'),
    archivePlan: db.prepare('INSERT INTO plan_archive (session_id, archived_at, payload_json) VALUES (?, ?, ?)'),
    deletePlan: db.prepare('DELETE FROM plans WHERE session_id = ?'),
    countPlan: db.prepare('SELECT 1 AS one FROM plans WHERE session_id = ?'),
    insertFp: db.prepare('INSERT INTO lineage (session_id, fingerprint, created_at) VALUES (?, ?, ?)'),
    fpHits: db.prepare('SELECT session_id, fingerprint FROM lineage ORDER BY rowid DESC LIMIT 500'),
  };
  return {
    path,
    loadPlan(sessionId) {
      const row = q.getPlan.get(sessionId);
      if (row === undefined) return null;
      try {
        const tree = JSON.parse(row.tree_json);
        const cursors = JSON.parse(row.cursors_json);
        if (tree?.root === null || typeof tree?.root !== 'object') return null;
        if (!Array.isArray(cursors) || cursors.length === 0) return null;
        return {
          session: sessionId,
          cwd: row.cwd,
          tree: tree,
          cursors,
          active: cursors.find((c) => c.status === 'active')?.id,
          rev: row.rev,
          hook: JSON.parse(row.hook_json ?? '{}'),
        };
      } catch {
        return null;
      }
    },
    savePlan(state, fingerprint) {
      const at = Date.now();
      q.touchSession.run(state.session, state.cwd ?? '', at, at);
      q.upsertPlan.run(
        state.session,
        state.rev ?? 1,
        JSON.stringify(state.tree),
        JSON.stringify(state.cursors ?? []),
        state.difficulty ?? 1,
        JSON.stringify(state.hook ?? {}),
        at,
      );
      if (fingerprint?.ids?.length > 1) {
        q.insertFp.run(state.session, JSON.stringify(fingerprint.ids), at);
      }
    },
    hasPlan(sessionId) {
      return q.countPlan.get(sessionId) !== undefined;
    },
    archiveAndDelete(sessionId) {
      const row = db.prepare('SELECT tree_json, cursors_json FROM plans WHERE session_id = ?').get(sessionId);
      if (row === undefined) return false;
      q.archivePlan.run(sessionId, Date.now(), JSON.stringify(row));
      q.deletePlan.run(sessionId);
      return true;
    },
    findInherited(inheritedIds, cwd) {
      let best = null;
      for (const hit of q.fpHits.all()) {
        let ids;
        try {
          ids = JSON.parse(hit.fingerprint);
        } catch {
          continue;
        }
        if (!Array.isArray(ids) || ids.length < 2) continue;
        if (subsequenceIndex(inheritedIds, ids) === -1) continue;
        if (best === null || ids.length > best.score) best = { session: hit.session_id, score: ids.length };
      }
      if (best === null) return null;
      const loaded = this.loadPlan(best.session);
      if (loaded === null) return null;
      if (cwd !== undefined && (loaded.cwd ?? '') !== cwd) return null;
      return loaded;
    },
    sizeBytes() {
      try {
        return statSync(path).size;
      } catch {
        return 0;
      }
    },
    close() {
      db.close();
    },
  };
}

/** True when the error message means the database file itself is unusable. */
function looksCorrupt(message) {
  return /not a database|malformed|SQLITE_CORRUPT|SQLITE_NOTADB|encrypted/i.test(message);
}

/** Configure the storage backend. `path` may be null/'json' for the JSON fallback.
 *  Returns {kind:'sqlite'|'json', error?, quarantined?}. Never throws. A corrupt
 *  database file is moved aside (never deleted) and the JSON snapshot path is used. */
export function configureStorage(path) {
  if (path === null || path === undefined || path === 'json') {
    store = null;
    return { kind: 'json' };
  }
  try {
    if (store !== null && store.path === path) return { kind: 'sqlite' };
    if (store !== null) store.close();
    store = createStore(path);
    return { kind: 'sqlite' };
  } catch (error) {
    store = null;
    const message = error instanceof Error ? error.message : String(error);
    let quarantined = null;
    if (looksCorrupt(message) && typeof path === 'string' && existsSync(path)) {
      const dest = `${path}.corrupt-${Date.now()}`;
      try {
        renameSync(path, dest);
        for (const suffix of ['-wal', '-shm']) {
          try {
            if (existsSync(path + suffix)) renameSync(path + suffix, dest + suffix);
          } catch {
            // Sidecar files are best-effort; the main file is what matters.
          }
        }
        quarantined = dest;
      } catch {
        quarantined = null;
      }
    }
    return { kind: 'json', error: message, quarantined: quarantined ?? undefined };
  }
}

export function getStorage() {
  return store;
}
