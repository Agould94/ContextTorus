// The demo mind. This is the entire knowledge network the portfolio demo
// ships with — six tori, each populated with agent stations holding
// compressed bit-states.
//
// ── PERSONALIZE ME ─────────────────────────────────────────────────────────
// Every station below is plain data: { ring, tube, topics, importance,
// content }. Edit the content strings to make the mind know about you.
// Stations cluster contiguously by ring so spatial locality is real.
// ───────────────────────────────────────────────────────────────────────────

import { Network, Torus, StationNode, VoidLink } from '../engine/types';

export const DOMAIN_COLORS: Record<string, string> = {
  technical: '#8b5cf6',
  work: '#3b82f6',
  creative: '#ec4899',
  learning: '#06b6d4',
  planning: '#14b8a6',
  personal: '#f97316',
};

interface StationSeed {
  ring: number;
  tube: number;
  topics: string[];
  importance: StationNode['importance'];
  content: string;
}

interface TorusSeed {
  domain: string;
  links: string[];
  stations: StationSeed[];
}

const SEEDS: TorusSeed[] = [
  {
    domain: 'technical',
    links: ['work', 'learning', 'creative', 'planning'],
    stations: [
      { ring: 0, tube: 2, topics: ['agents', 'orchestration', 'architecture'], importance: 'CRITICAL',
        content: '[S] ContextTorus organizes parallel agents on toroidal graphs: each torus is a knowledge domain, each surface node an agent station holding standing context' },
      { ring: 1, tube: 2, topics: ['agents', 'routing', 'voids'], importance: 'HIGH',
        content: '[S] Zero points (torus centers) hold no content — they are routers linked void-to-void, giving O(1) jumps between any two domains in the mind' },
      { ring: 2, tube: 3, topics: ['agents', 'latency', 'flash-query'], importance: 'HIGH',
        content: '[S] Flash queries fan out through void links with bounded jumps; stations answer from precomputed bit-states, so a query costs lookups, not LLM calls' },
      { ring: 3, tube: 2, topics: ['react', 'typescript', 'frontend'], importance: 'HIGH',
        content: '[S] Frontend proficiency: React 18, TypeScript, Zustand state, Vite builds; this demo is react-three-fiber over three.js rendering the live network' },
      { ring: 4, tube: 3, topics: ['threejs', 'visualization', '3d'], importance: 'MEDIUM',
        content: '[S] 3D pipeline: parametric torus math places every station at (theta, phi); the same coordinates drive both routing locality and what you see on screen' },
      { ring: 5, tube: 2, topics: ['python', 'fastapi', 'backend'], importance: 'MEDIUM',
        content: '[S] Backend: Python dataclass core (torus grids, circular context loops, void BFS) with FastAPI service layer and SQLite persistence' },
      { ring: 6, tube: 3, topics: ['dotnet', 'csharp', 'backend'], importance: 'MEDIUM',
        content: '[S] Also ships production C#: .NET, Entity Framework, ASP.NET MVC and Web API, SignalR real-time channels' },
      { ring: 7, tube: 2, topics: ['compression', 'context', 'llm'], importance: 'HIGH',
        content: '[S] Context compression keeps each station wakeable: 4 levels from filler-stripping to structured facts, all formats designed to stay LLM-readable' },
      { ring: 8, tube: 3, topics: ['embeddings', 'search', 'retrieval'], importance: 'MEDIUM',
        content: '[Q] How do stations get placed? → [A] By semantic similarity: neighboring nodes on a torus hold related knowledge, so locality is meaningful, not cosmetic' },
    ],
  },
  {
    domain: 'work',
    links: ['technical', 'planning'],
    stations: [
      { ring: 0, tube: 4, topics: ['fullstack', 'ownership', 'engineering'], importance: 'HIGH',
        content: '[S] Full-stack engineer: owns features end to end across backend APIs, web frontends, and mobile — from schema design to pixels' },
      { ring: 1, tube: 4, topics: ['production', 'operations', 'azure'], importance: 'MEDIUM',
        content: '[S] Runs production systems on Azure: App Service, SQL, Blob Storage, Application Insights; debugs live incidents down to the query plan' },
      { ring: 2, tube: 5, topics: ['realtime', 'signalr', 'gps'], importance: 'MEDIUM',
        content: '[S] Built real-time tracking platforms: live GPS ingestion, SignalR fan-out to dashboards, offline-first mobile clients that sync when signal returns' },
      { ring: 3, tube: 4, topics: ['refactoring', 'legacy', 'migration'], importance: 'MEDIUM',
        content: '[S] Comfortable modernizing legacy codebases incrementally: auth migrations, SPA extraction from server-rendered pages, state management overhauls' },
      { ring: 4, tube: 5, topics: ['agents', 'tooling', 'ai'], importance: 'HIGH',
        content: '[S] Uses agentic tooling daily in real work — multi-agent code review, orchestrated refactors — and builds the substrate those agents should run on' },
    ],
  },
  {
    domain: 'creative',
    links: ['technical', 'personal'],
    stations: [
      { ring: 0, tube: 1, topics: ['design', 'visualization', 'motion'], importance: 'HIGH',
        content: '[S] This page is the design thesis: a mind in black space, domains as colored toroids, and a query you can physically watch propagate' },
      { ring: 1, tube: 1, topics: ['design', 'signal', 'animation'], importance: 'MEDIUM',
        content: '[S] One signature element, everything else quiet: the warm synapse pulse is the only loud thing on screen — the data provides the color' },
      { ring: 2, tube: 2, topics: ['writing', 'documentation'], importance: 'MEDIUM',
        content: '[S] Writes the way the compressor stores: VISION.md translates a spoken rant into canonical architecture vocabulary anyone can build against' },
      { ring: 3, tube: 1, topics: ['metaphor', 'topology', 'torus'], importance: 'MEDIUM',
        content: '[S] The torus is the metaphor made load-bearing: no edges means no context falls off; the hole in the middle becomes the most connected point' },
    ],
  },
  {
    domain: 'learning',
    links: ['technical', 'planning'],
    stations: [
      { ring: 0, tube: 6, topics: ['agents', 'orchestration', 'research'], importance: 'HIGH',
        content: '[S] Current study: agent orchestration patterns — tiered escalation (lookup → wake → deep dive), adversarial verification, bounded fan-out' },
      { ring: 1, tube: 6, topics: ['embeddings', 'vectors', 'local'], importance: 'MEDIUM',
        content: '[S] Learning local-first retrieval: ONNX embedding models and sqlite-vec so the whole mind fits in one file on disk and never phones home' },
      { ring: 2, tube: 7, topics: ['topology', 'graphs', 'math'], importance: 'MEDIUM',
        content: '[S] Toroidal topology notes: wrap-around modulo indexing, uniform accessibility (no privileged center on the surface), natural per-torus parallelism' },
      { ring: 3, tube: 6, topics: ['llm', 'context', 'memory'], importance: 'HIGH',
        content: '[S] Core problem studied: LLMs forget everything between sessions; persistent spatial memory with visible addresses is the fix this project explores' },
    ],
  },
  {
    domain: 'planning',
    links: ['technical', 'learning', 'work'],
    stations: [
      { ring: 0, tube: 0, topics: ['roadmap', 'mvp', 'milestones'], importance: 'HIGH',
        content: '[S] Roadmap: M1 service layer → M2 real embeddings → M3 instrumented flash queries vs RAG baseline → M4 live thinking visualization (this demo)' },
      { ring: 1, tube: 0, topics: ['demo', 'portfolio', 'goals'], importance: 'HIGH',
        content: '[S] Short-term goal: this live demo — fully client-side, zero API keys, real graph routing in the browser as the honest L0 tier of the architecture' },
      { ring: 2, tube: 1, topics: ['desktop', 'local', 'tauri'], importance: 'MEDIUM',
        content: '[S] End state: a desktop app over local solid-state memory — Tauri shell, SQLite store, retrieval that never leaves the machine' },
      { ring: 3, tube: 0, topics: ['metrics', 'latency', 'baseline'], importance: 'MEDIUM',
        content: '[I] Measure, don\'t assert: every flash query reports stations consulted, tokens read, and compute time — race it against flat RAG' },
    ],
  },
  {
    domain: 'personal',
    links: ['creative'],
    stations: [
      { ring: 0, tube: 5, topics: ['philosophy', 'tools', 'memory'], importance: 'MEDIUM',
        content: '[S] Belief: tools for thought should be inspectable — you should be able to point at where your AI keeps a memory the way you point at a shelf' },
      { ring: 1, tube: 5, topics: ['local-first', 'privacy', 'ownership'], importance: 'HIGH',
        content: '[S] Your mind is yours: everything this system knows lives on your disk, in a format you can read, move, or delete' },
      { ring: 2, tube: 6, topics: ['craft', 'curiosity'], importance: 'LOW',
        content: '[S] Builds speculative structures to find out if they hold — the torus started as a sketch about doughnuts and became a routing fabric' },
    ],
  },
];

// ---------------------------------------------------------------------------
// Network assembly
// ---------------------------------------------------------------------------

const MAJOR_R = 5;
const MINOR_R = 2;
const RING_DIV = 12;
const TUBE_DIV = 8;
const CONSTELLATION_R = 19;

const IMPORTANCE_TOKENS: Record<StationNode['importance'], number> = {
  LOW: 90, MEDIUM: 160, HIGH: 240, CRITICAL: 320,
};

// Colors handed out to domains the agent creates at runtime
export const EXTRA_COLORS = [
  '#f43f5e', '#eab308', '#10b981', '#6366f1', '#d946ef', '#0ea5e9', '#84cc16', '#a855f7',
];

/** Recompute constellation positions so N tori sit evenly on the ring. */
export function relayoutConstellation(tori: Torus[]): Torus[] {
  const count = tori.length;
  const radius = CONSTELLATION_R + Math.max(0, count - 6) * 1.6;
  return tori.map((t, index) => ({
    ...t,
    position: [
      radius * Math.cos((2 * Math.PI * index) / count),
      (index % 2 === 0 ? 1 : -1) * 2.2,
      radius * Math.sin((2 * Math.PI * index) / count),
    ] as [number, number, number],
    rotation: [
      Math.PI / 2 + (index % 3 - 1) * 0.28,
      0,
      (index % 2 === 0 ? 1 : -1) * 0.22,
    ] as [number, number, number],
  }));
}

function buildNodes(domain: string, seeded: Map<string, StationSeed>): StationNode[] {
  const nodes: StationNode[] = [];
  for (let i = 0; i < RING_DIV; i++) {
    const phi = (2 * Math.PI * i) / RING_DIV;
    for (let j = 0; j < TUBE_DIV; j++) {
      const theta = (2 * Math.PI * j) / TUBE_DIV;
      // Local torus-frame coordinates; world transform applied in the scene
      const x = (MAJOR_R + MINOR_R * Math.cos(theta)) * Math.cos(phi);
      const y = (MAJOR_R + MINOR_R * Math.cos(theta)) * Math.sin(phi);
      const z = MINOR_R * Math.sin(theta);

      const s = seeded.get(`${i}_${j}`);
      // Stagger seed ages deterministically so the time layer is visible in the demo
      const ageDays = ((i * 7 + j * 3) % 45) + 1;
      const createdAt = Date.now() - ageDays * 86_400_000;
      nodes.push({
        id: `${domain}_r${i}_t${j}`,
        x, y, z,
        ring: i,
        tube: j,
        hasContent: !!s,
        topics: s ? s.topics : [],
        importance: s ? s.importance : 'LOW',
        tokenCount: s ? IMPORTANCE_TOKENS[s.importance] : 0,
        compressedContext: s?.content,
        ...(s ? { createdAt, lastAccessedAt: createdAt, accessCount: 0, source: 'seed' as const } : {}),
      });
    }
  }
  return nodes;
}

/**
 * Grow a torus by adding rings — the mind never runs out of room.
 *
 * Existing stations keep their (ring, tube) addresses and ids; only their 3D
 * positions shift as the ring spacing changes. New rings arrive empty. Called
 * automatically by the write path when a domain approaches capacity.
 */
export function growTorus(torus: Torus, addRings = 6): Torus {
  const g = torus.geometry;
  const newRings = g.ringDivisions + addRings;
  const byAddress = new Map(torus.nodes.map(n => [`${n.ring}_${n.tube}`, n]));

  const nodes: StationNode[] = [];
  for (let i = 0; i < newRings; i++) {
    const phi = (2 * Math.PI * i) / newRings;
    for (let j = 0; j < g.tubeDivisions; j++) {
      const theta = (2 * Math.PI * j) / g.tubeDivisions;
      const x = (g.majorRadius + g.minorRadius * Math.cos(theta)) * Math.cos(phi);
      const y = (g.majorRadius + g.minorRadius * Math.cos(theta)) * Math.sin(phi);
      const z = g.minorRadius * Math.sin(theta);
      const existing = byAddress.get(`${i}_${j}`);
      nodes.push(
        existing
          ? { ...existing, x, y, z }
          : {
              id: `${torus.domain}_r${i}_t${j}`,
              x, y, z, ring: i, tube: j,
              hasContent: false, topics: [], importance: 'LOW', tokenCount: 0,
            }
      );
    }
  }

  return {
    ...torus,
    geometry: { ...g, ringDivisions: newRings },
    nodes,
    stats: { ...torus.stats, totalNodes: nodes.length },
  };
}

/** True when a domain is full or nearly full and should grow before writing. */
export function needsGrowth(torus: Torus): boolean {
  return torus.stats.nodesWithContent >= torus.stats.totalNodes * 0.85;
}

/** Create an empty torus for a new domain. Position it via relayoutConstellation. */
export function makeEmptyTorus(domain: string, links: string[], color: string): Torus {
  return {
    torus_id: `torus_${domain}`,
    domain,
    domain_tags: [domain],
    color,
    position: [0, 0, 0],
    rotation: [Math.PI / 2, 0, 0],
    geometry: {
      majorRadius: MAJOR_R,
      minorRadius: MINOR_R,
      ringDivisions: RING_DIV,
      tubeDivisions: TUBE_DIV,
    },
    nodes: buildNodes(domain, new Map()),
    void: {
      id: `void_${domain}`,
      linkedVoids: links.map(d => `torus_${d}`),
    },
    stats: { totalNodes: RING_DIV * TUBE_DIV, nodesWithContent: 0, totalTokens: 0 },
  };
}

function buildTorus(seed: TorusSeed): Torus {
  const seeded = new Map<string, StationSeed>();
  for (const s of seed.stations) seeded.set(`${s.ring}_${s.tube}`, s);
  const nodes = buildNodes(seed.domain, seeded);

  return {
    ...makeEmptyTorus(seed.domain, seed.links, DOMAIN_COLORS[seed.domain]),
    nodes,
    stats: {
      totalNodes: nodes.length,
      nodesWithContent: seed.stations.length,
      totalTokens: seed.stations.reduce((sum, s) => sum + IMPORTANCE_TOKENS[s.importance], 0),
    },
  };
}

export function buildDemoNetwork(): Network {
  const tori = relayoutConstellation(SEEDS.map(s => buildTorus(s)));

  const voidLinks: VoidLink[] = [];
  const seen = new Set<string>();
  for (const t of tori) {
    for (const target of t.void.linkedVoids) {
      const key = [t.torus_id, target].sort().join('|');
      if (!seen.has(key)) {
        voidLinks.push({ source: t.torus_id, target });
        seen.add(key);
      }
    }
  }

  return {
    network_id: 'demo_mind',
    user_id: 'operator',
    tori,
    voidLinks,
    stats: {
      total_tori: tori.length,
      total_tokens: tori.reduce((s, t) => s + t.stats.totalTokens, 0),
      total_stations: tori.reduce((s, t) => s + t.stats.nodesWithContent, 0),
    },
  };
}

export const EXAMPLE_QUERIES = [
  'How does the flash query stay fast?',
  'What is this demo built with?',
  'Why a torus instead of a graph database?',
  'What does local-first mean here?',
  'What production systems has the operator run?',
];
