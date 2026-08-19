// Mind storage — SQLite is the canonical store (~/.contexttorus/mind.db).
//
// WAL mode makes it safe for multiple processes to share one mind: every
// Claude Code session spawns its own MCP server instance, the HTTP bridge
// may run separately, and later the Tauri app opens the same file. A `rev`
// counter in the meta table lets each process cheaply detect writes by the
// others and reload before acting.
//
// JSON remains the interchange format: a --mind path ending in .json uses
// legacy JSON storage, and an existing mind.json auto-migrates into the db
// on first run.

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { Network, Torus, StationNode } from '../frontend/src/engine/types';

export interface MindStore {
  load(): Network;
  save(network: Network): void;
  /** True when another process has written since our last load. */
  isStale(): boolean;
  describePath(): string;
}

// ---------------------------------------------------------------------------
// SQLite store
// ---------------------------------------------------------------------------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS domains (
  torus_id TEXT PRIMARY KEY,
  domain TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL,
  position_json TEXT NOT NULL,
  rotation_json TEXT NOT NULL,
  geometry_json TEXT NOT NULL,
  links_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY,
  torus_id TEXT NOT NULL REFERENCES domains(torus_id) ON DELETE CASCADE,
  ring INTEGER NOT NULL,
  tube INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
  has_content INTEGER NOT NULL DEFAULT 0,
  content TEXT,
  topics_json TEXT NOT NULL DEFAULT '[]',
  importance TEXT NOT NULL DEFAULT 'LOW',
  token_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER,
  last_accessed_at INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_stations_torus ON stations(torus_id);
`;

class SqliteStore implements MindStore {
  private db: Database.Database;
  private loadedRev = -1;

  constructor(private dbPath: string, seed: () => Network, migrateJsonPath?: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(SCHEMA);

    if (this.rev() === null) {
      // Fresh database: migrate from an existing JSON mind, or seed anew.
      let initial: Network | null = null;
      if (migrateJsonPath && fs.existsSync(migrateJsonPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(migrateJsonPath, 'utf-8'));
          const network = parsed?.network ?? parsed;
          if (network?.tori?.length) {
            initial = network;
            console.error(`[contexttorus] migrated ${migrateJsonPath} → ${dbPath}`);
          }
        } catch { /* unreadable — seed instead */ }
      }
      this.save(initial ?? seed());
    }
  }

  private rev(): number | null {
    const row = this.db.prepare(`SELECT value FROM meta WHERE key = 'rev'`).get() as { value: string } | undefined;
    return row ? Number(row.value) : null;
  }

  isStale(): boolean {
    return this.rev() !== this.loadedRev;
  }

  load(): Network {
    const domains = this.db.prepare('SELECT * FROM domains').all() as any[];
    const stations = this.db.prepare('SELECT * FROM stations ORDER BY torus_id, ring, tube').all() as any[];
    const byTorus = new Map<string, StationNode[]>();
    for (const s of stations) {
      const node: StationNode = {
        id: s.id, ring: s.ring, tube: s.tube, x: s.x, y: s.y, z: s.z,
        hasContent: !!s.has_content,
        topics: JSON.parse(s.topics_json),
        importance: s.importance,
        tokenCount: s.token_count,
        compressedContext: s.content ?? undefined,
        createdAt: s.created_at ?? undefined,
        lastAccessedAt: s.last_accessed_at ?? undefined,
        accessCount: s.access_count,
        source: s.source ?? undefined,
      };
      if (!byTorus.has(s.torus_id)) byTorus.set(s.torus_id, []);
      byTorus.get(s.torus_id)!.push(node);
    }

    const tori: Torus[] = domains.map(d => {
      const nodes = byTorus.get(d.torus_id) ?? [];
      const withContent = nodes.filter(n => n.hasContent);
      return {
        torus_id: d.torus_id,
        domain: d.domain,
        domain_tags: [d.domain],
        color: d.color,
        position: JSON.parse(d.position_json),
        rotation: JSON.parse(d.rotation_json),
        geometry: JSON.parse(d.geometry_json),
        nodes,
        void: { id: `void_${d.domain}`, linkedVoids: JSON.parse(d.links_json) },
        stats: {
          totalNodes: nodes.length,
          nodesWithContent: withContent.length,
          totalTokens: withContent.reduce((sum, n) => sum + n.tokenCount, 0),
        },
      };
    });

    const voidLinks: Network['voidLinks'] = [];
    const seen = new Set<string>();
    const ids = new Set(tori.map(t => t.torus_id));
    for (const t of tori) {
      for (const target of t.void.linkedVoids) {
        if (!ids.has(target)) continue;
        const key = [t.torus_id, target].sort().join('|');
        if (!seen.has(key)) { voidLinks.push({ source: t.torus_id, target }); seen.add(key); }
      }
    }

    this.loadedRev = this.rev() ?? 0;
    return {
      network_id: 'personal_mind',
      user_id: (this.db.prepare(`SELECT value FROM meta WHERE key = 'user_id'`).get() as any)?.value ?? 'user',
      tori,
      voidLinks,
      stats: {
        total_tori: tori.length,
        total_tokens: tori.reduce((s, t) => s + t.stats.totalTokens, 0),
        total_stations: tori.reduce((s, t) => s + t.stats.nodesWithContent, 0),
      },
    };
  }

  save(network: Network): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM stations').run();
      this.db.prepare('DELETE FROM domains').run();
      const insDomain = this.db.prepare(
        'INSERT INTO domains (torus_id, domain, color, position_json, rotation_json, geometry_json, links_json) VALUES (?,?,?,?,?,?,?)');
      const insStation = this.db.prepare(
        `INSERT INTO stations (id, torus_id, ring, tube, x, y, z, has_content, content, topics_json, importance, token_count, created_at, last_accessed_at, access_count, source)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const t of network.tori) {
        insDomain.run(t.torus_id, t.domain, t.color,
          JSON.stringify(t.position), JSON.stringify(t.rotation),
          JSON.stringify(t.geometry), JSON.stringify(t.void.linkedVoids));
        for (const n of t.nodes) {
          insStation.run(n.id, t.torus_id, n.ring, n.tube, n.x, n.y, n.z,
            n.hasContent ? 1 : 0, n.compressedContext ?? null,
            JSON.stringify(n.topics), n.importance, n.tokenCount,
            n.createdAt ?? null, n.lastAccessedAt ?? null, n.accessCount ?? 0,
            n.source ?? null);
        }
      }
      const newRev = (this.rev() ?? 0) + 1;
      this.db.prepare(`INSERT INTO meta (key, value) VALUES ('rev', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(newRev));
      this.db.prepare(`INSERT INTO meta (key, value) VALUES ('user_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(network.user_id);
      this.loadedRev = newRev;
    });
    tx();
  }

  describePath(): string { return this.dbPath; }
}

// ---------------------------------------------------------------------------
// Legacy JSON store (used when --mind points at a .json file)
// ---------------------------------------------------------------------------

class JsonStore implements MindStore {
  private lastMtime = 0;

  constructor(private jsonPath: string, seed: () => Network) {
    if (!fs.existsSync(jsonPath)) {
      fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
      this.save(seed());
    }
  }

  isStale(): boolean {
    try { return fs.statSync(this.jsonPath).mtimeMs !== this.lastMtime; } catch { return true; }
  }

  load(): Network {
    const parsed = JSON.parse(fs.readFileSync(this.jsonPath, 'utf-8'));
    this.lastMtime = fs.statSync(this.jsonPath).mtimeMs;
    return parsed?.network ?? parsed;
  }

  save(network: Network): void {
    const tmp = `${this.jsonPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, savedAt: Date.now(), network }, null, 2));
    fs.renameSync(tmp, this.jsonPath);
    this.lastMtime = fs.statSync(this.jsonPath).mtimeMs;
  }

  describePath(): string { return this.jsonPath; }
}

export function openStore(mindPath: string, seed: () => Network): MindStore {
  if (mindPath.toLowerCase().endsWith('.json')) {
    return new JsonStore(mindPath, seed);
  }
  // Auto-migrate a sibling mind.json (the pre-SQLite store) on first run
  const legacyJson = path.join(path.dirname(mindPath), 'mind.json');
  return new SqliteStore(mindPath, seed, legacyJson);
}
