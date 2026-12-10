// SQLite storage for session-side data (plans, stats, lineage, promotions).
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
    CREATE TABLE IF NOT EXISTS node_stats (
      tree TEXT NOT NULL, node_id TEXT NOT NULL, samples INTEGER NOT NULL DEFAULT 0,
      mean_tokens REAL NOT NULL DEFAULT 0, mean_rounds REAL NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL, PRIMARY KEY (tree, node_id)
    );
    CREATE TABLE IF NOT EXISTS lineage (
      session_id TEXT NOT NULL, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lineage_fp ON lineage(fingerprint);
    CREATE TABLE IF NOT EXISTS books (
      tree TEXT PRIMARY KEY, name TEXT, scope TEXT NOT NULL DEFAULT 'global',
      source TEXT, fingerprint TEXT, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS domain_trees (
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, name TEXT,
      tree_json TEXT NOT NULL, provenance_json TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stats_voids (
      id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, node_id TEXT,
      samples INTEGER NOT NULL, tokens INTEGER NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, domain_session TEXT, domain_tree TEXT,
      domain_node TEXT, global_tree TEXT, global_node TEXT, decision TEXT NOT NULL,
      evidence TEXT, created_at INTEGER NOT NULL
    );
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

const PROVENANCE_KINDS = new Set(['skill', 'url', 'book', 'project', 'person', 'session', 'domain']);

/** Validate provenance and fill missing per-node provenance from the tree root. */
export function normalizeDomainTree(tree, provenance) {
  if (tree === null || typeof tree !== 'object' || tree.root === null || typeof tree.root !== 'object') {
    throw new Error('domain tree must have a root object');
  }
  if (provenance === null || typeof provenance !== 'object') throw new Error('provenance is required for every domain node');
  if (!PROVENANCE_KINDS.has(provenance.kind)) throw new Error(`provenance.kind must be one of ${[...PROVENANCE_KINDS].join(', ')}`);
  if (provenance.kind === 'session' && typeof provenance.session !== 'string') throw new Error('provenance.session is required for session-scoped nodes');
  const fill = (node, inherited) => {
    if (node === null || typeof node !== 'object') throw new Error('domain node must be an object');
    const p = node.provenance ?? inherited;
    if (p === null || typeof p !== 'object' || !PROVENANCE_KINDS.has(p.kind)) throw new Error(`node ${node.id ?? '?'} is missing provenance`);
    const copy = { ...node, provenance: p };
    if (Array.isArray(node.children)) copy.children = node.children.map((child) => fill(child, p));
    return copy;
  };
  return { tree: { ...tree, root: fill(tree.root, provenance) }, provenance };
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
    getStats: db.prepare('SELECT node_id, samples, mean_tokens, mean_rounds FROM node_stats WHERE tree = ?'),
    getDomain: db.prepare('SELECT * FROM domain_trees WHERE id = ?'),
    upsertDomain: db.prepare('INSERT INTO domain_trees (id, scope, name, tree_json, provenance_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET scope = excluded.scope, name = excluded.name, tree_json = excluded.tree_json, provenance_json = excluded.provenance_json, updated_at = excluded.updated_at'),
    listDomains: db.prepare('SELECT id, scope, name, updated_at FROM domain_trees ORDER BY updated_at DESC'),
    deleteDomain: db.prepare('DELETE FROM domain_trees WHERE id = ?'),
    addPromotion: db.prepare('INSERT INTO promotions (domain_session, domain_tree, domain_node, global_tree, global_node, decision, evidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    listPromotionRows: db.prepare('SELECT * FROM promotions ORDER BY id DESC LIMIT 200'),
    upsertStats: db.prepare('INSERT INTO node_stats (tree, node_id, samples, mean_tokens, mean_rounds, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(tree, node_id) DO UPDATE SET samples = excluded.samples, mean_tokens = excluded.mean_tokens, mean_rounds = excluded.mean_rounds, updated_at = excluded.updated_at'),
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
          difficulty: row.difficulty,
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
    saveDomainTree({ id, scope = 'session', name = null, tree, provenance }) {
      const normalized = normalizeDomainTree(tree, provenance);
      const at = Date.now();
      const existing = q.getDomain.get(id);
      q.upsertDomain.run(id, scope, name, JSON.stringify(normalized.tree), JSON.stringify(normalized.provenance), existing?.created_at ?? at, at);
      return { id, scope, name, updated_at: at };
    },
    loadDomainTree(id) {
      const row = q.getDomain.get(id);
      if (row === undefined) return null;
      return {
        id: row.id,
        scope: row.scope,
        name: row.name,
        tree: JSON.parse(row.tree_json),
        provenance: JSON.parse(row.provenance_json),
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    },
    listDomainTrees(scope = undefined) {
      return q.listDomains.all().filter((row) => scope === undefined || row.scope === scope);
    },
    deleteDomainTree(id) {
      q.deleteDomain.run(id);
    },
    recordPromotion({ domain_session = null, domain_tree = null, domain_node = null, global_tree = null, global_node = null, decision, evidence }) {
      if (decision !== 'merge' && decision !== 'reject') throw new Error("promotion decision must be 'merge' or 'reject'");
      q.addPromotion.run(domain_session, domain_tree, domain_node, global_tree, global_node, decision, evidence ?? null, Date.now());
    },
    listPromotions() {
      return q.listPromotionRows.all();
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
    getStats(tree) {
      const out = {};
      for (const row of q.getStats.all(tree)) {
        out[row.node_id] = { samples: row.samples, mean_tokens: row.mean_tokens, mean_rounds: row.mean_rounds };
      }
      return out;
    },
    recordVoid(entry) {
      db.prepare('INSERT INTO stats_voids (session_id, node_id, samples, tokens, reason, created_at) VALUES (?,?,?,?,?,?)')
        .run(entry.session ?? null, entry.node ?? null, entry.samples ?? 0, entry.tokens ?? 0, entry.reason ?? '', entry.at ?? Date.now());
    },
    listVoids(sessionId) {
      return db.prepare('SELECT node_id, samples, tokens, reason, created_at FROM stats_voids WHERE session_id = ? ORDER BY id').all(sessionId);
    },
    saveStats(tree, nodes) {
      const at = Date.now();
      for (const [nodeId, s] of Object.entries(nodes ?? {})) {
        if (!s || typeof s !== 'object') continue;
        q.upsertStats.run(tree, nodeId, s.samples ?? 0, s.mean_tokens ?? 0, s.mean_rounds ?? 0, at);
      }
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

/** Size of the configured database file in bytes (0 when JSON fallback). */
export function dbSizeBytes() {
  if (store === null) return 0;
  try {
    return statSync(store.path).size;
  } catch {
    return 0;
  }
}
