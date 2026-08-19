// The flash query engine — the L0 tier of the ContextTorus architecture,
// running entirely in the browser.
//
// A query enters the best-matching zero point, fans out across void links
// (bounded jumps, bounded fan-out), agent stations answer from their
// precomputed bit-states, and answers synthesize on the way back. No LLM
// calls: this is real graph routing over real data, honestly labeled.

import {
  Network, Torus, StationNode,
  QueryTrace, TraceEvent, StationContribution,
} from './types';
import { freshness } from './ingest';

const MAX_VOID_JUMPS = 2;
const FAN_OUT_LIMIT = 3;
const STATIONS_PER_TORUS = 3;
const MIN_STATION_SCORE = 0.35;
const MIN_HOP_SCORE = 0.9; // aggregate score a torus needs to justify a hop

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does',
  'did', 'has', 'have', 'had', 'what', 'how', 'why', 'when', 'where', 'who',
  'which', 'can', 'could', 'would', 'should', 'i', 'you', 'it', 'this',
  'that', 'these', 'those', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'and', 'or', 'not', 'here', 'there', 'about', 'into', 'from', 'its',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(w => w.length > 2 && !STOPWORDS.has(w));
}

/** Light stemmer so "agents" matches "agent", "routing" matches "route-ish" terms. */
function stem(word: string): string {
  return word.replace(/(ings?|ies|ed|es|s)$/, '');
}

const IMPORTANCE_WEIGHT: Record<StationNode['importance'], number> = {
  LOW: 0.1, MEDIUM: 0.2, HIGH: 0.35, CRITICAL: 0.5,
};

/**
 * IDF over the whole network for this query's terms: a stem that appears in
 * few memories carries far more routing signal than one that appears
 * everywhere ("project", "user"). Computed once per flash.
 */
export function computeIdf(network: Network, queryStems: Set<string>): Map<string, number> {
  const df = new Map<string, number>();
  let docs = 0;
  for (const torus of network.tori) {
    for (const node of torus.nodes) {
      if (!node.hasContent) continue;
      docs++;
      const nodeStems = new Set([
        ...tokenize(node.compressedContext ?? '').map(stem),
        ...node.topics.flatMap(t => tokenize(t).map(stem)),
      ]);
      for (const q of queryStems) {
        if (nodeStems.has(q)) df.set(q, (df.get(q) ?? 0) + 1);
      }
    }
  }
  const idf = new Map<string, number>();
  for (const q of queryStems) {
    idf.set(q, Math.log(1 + docs / (1 + (df.get(q) ?? 0))));
  }
  return idf;
}

/**
 * Score one agent station's bit-state against the query terms.
 * Content matches are IDF-weighted (rare terms dominate); topic matches
 * weigh heavily since topics are curated; importance and freshness break
 * ties — the same shape as the backend's TorusNetwork.semantic_search.
 */
export function scoreStation(station: StationNode, queryStems: Set<string>, idf?: Map<string, number>): number {
  if (!station.hasContent || queryStems.size === 0) return 0;

  let topicHits = 0;
  for (const topic of station.topics) {
    for (const part of tokenize(topic)) {
      if (queryStems.has(stem(part))) { topicHits++; break; }
    }
  }

  const contentStems = new Set(tokenize(station.compressedContext ?? '').map(stem));
  const weightOf = (q: string) => idf?.get(q) ?? 1;
  let matchedWeight = 0;
  let totalWeight = 0;
  for (const q of queryStems) {
    const w = weightOf(q);
    totalWeight += w;
    if (contentStems.has(q)) matchedWeight += w;
  }

  if (topicHits === 0 && matchedWeight === 0) return 0;

  const topicScore = topicHits / Math.max(station.topics.length, 1);
  const contentScore = totalWeight > 0 ? matchedWeight / totalWeight : 0;
  // Time layer: fresh or recently-accessed memories get a mild boost —
  // relevance still dominates, so old-but-right knowledge is never buried.
  const recencyScore = freshness(station) * 0.2;
  return topicScore * 1.0 + contentScore * 1.2 + IMPORTANCE_WEIGHT[station.importance] + recencyScore;
}

interface TorusResult {
  torus: Torus;
  hop: number;
  stations: { station: StationNode; score: number }[];
  aggregate: number;
}

function evaluateTorus(torus: Torus, hop: number, queryStems: Set<string>, idf?: Map<string, number>): TorusResult {
  const scored = torus.nodes
    .map(station => ({ station, score: scoreStation(station, queryStems, idf) }))
    .filter(s => s.score >= MIN_STATION_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, STATIONS_PER_TORUS);

  return {
    torus,
    hop,
    stations: scored,
    aggregate: scored.reduce((sum, s) => sum + s.score, 0),
  };
}

function trimExcerpt(content: string): string {
  return content.replace(/^\[[A-Z]\]\s*/, '').replace(/\[[A-Z]\]\s*/g, ' — ');
}

function synthesize(contributions: StationContribution[]): string {
  if (contributions.length === 0) {
    return 'No agent station holds a bit-state matching this query. The mind knows what it knows — try one of the example prompts, or teach it something new.';
  }
  const lead = contributions[0];
  const rest = contributions.slice(1);
  const parts: string[] = [];
  parts.push(trimExcerpt(lead.excerpt) + ` [${lead.domain} ${lead.ring}.${lead.tube}]`);
  for (const c of rest) {
    parts.push('• ' + trimExcerpt(c.excerpt) + ` [${c.domain} ${c.ring}.${c.tube}]`);
  }
  return parts.join('\n');
}

/**
 * Run a flash query against the network. Pure function: returns the full
 * trace with a paced animation timeline; the caller owns the clock.
 */
export function flashQuery(network: Network, query: string): QueryTrace {
  const t0 = performance.now();
  const queryStems = new Set(tokenize(query).map(stem));
  const byId = new Map(network.tori.map(t => [t.torus_id, t]));

  // 1. Route: pick the entry zero point — the torus whose stations score best.
  const idf = computeIdf(network, queryStems);
  const allEvaluated = network.tori.map(t => evaluateTorus(t, 0, queryStems, idf));
  allEvaluated.sort((a, b) => b.aggregate - a.aggregate);
  const entry = allEvaluated[0];

  const activated: TorusResult[] = [];
  const visited = new Set<string>();

  if (entry.aggregate > 0) {
    activated.push(entry);
    visited.add(entry.torus.torus_id);

    // 2. Flash: breadth-first through void links, bounded jumps + fan-out.
    let frontier = [entry.torus];
    for (let hop = 1; hop <= MAX_VOID_JUMPS; hop++) {
      const nextFrontier: Torus[] = [];
      for (const torus of frontier) {
        const candidates = torus.void.linkedVoids
          .filter(id => !visited.has(id))
          .map(id => byId.get(id))
          .filter((t): t is Torus => !!t)
          .map(t => evaluateTorus(t, hop, queryStems, idf))
          .filter(r => r.aggregate >= MIN_HOP_SCORE)
          .sort((a, b) => b.aggregate - a.aggregate)
          .slice(0, FAN_OUT_LIMIT);

        for (const result of candidates) {
          visited.add(result.torus.torus_id);
          activated.push(result);
          nextFrontier.push(result.torus);
        }
      }
      frontier = nextFrontier;
      if (frontier.length === 0) break;
    }
  }

  // 3. Collect contributions, best first.
  const contributions: StationContribution[] = activated
    .flatMap(r => r.stations.map(s => ({
      stationId: s.station.id,
      torusId: r.torus.torus_id,
      domain: r.torus.domain,
      ring: s.station.ring,
      tube: s.station.tube,
      score: s.score,
      excerpt: s.station.compressedContext ?? '',
      tokenCount: s.station.tokenCount,
    })))
    .sort((a, b) => b.score - a.score);

  const computeMs = performance.now() - t0;

  // 4. Build the animation timeline. The routing itself takes microseconds;
  //    the timeline paces it so a human can watch the propagation.
  const events: TraceEvent[] = [];
  const reducedMotion = typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pace = (ms: number) => (reducedMotion ? 0 : ms);

  events.push({
    type: 'caller_dispatch',
    tAnim: 0,
    torusId: entry.torus.torus_id,
    hop: 0,
    label: `Caller dispatches into ${entry.torus.domain} zero point`,
  });
  events.push({
    type: 'void_pulse',
    tAnim: pace(500),
    torusId: entry.torus.torus_id,
    hop: 0,
    label: `${entry.torus.domain} zero point routes the query`,
  });

  let cursor = pace(800);
  const parentByHop = new Map<string, string>();
  for (const result of activated) {
    if (result.hop === 0) {
      result.stations.forEach((s, i) => {
        events.push({
          type: 'station_activate',
          tAnim: cursor + pace(i * 180),
          torusId: result.torus.torus_id,
          stationId: s.station.id,
          score: s.score,
          hop: 0,
          label: `station ${result.torus.domain} ${s.station.ring}.${s.station.tube} answers from bit-state (score ${s.score.toFixed(2)})`,
        });
      });
    }
  }
  cursor += pace(650);

  for (let hop = 1; hop <= MAX_VOID_JUMPS; hop++) {
    const atHop = activated.filter(r => r.hop === hop);
    if (atHop.length === 0) break;
    for (const result of atHop) {
      // Find any activated torus one hop closer that links to this one
      const parent = activated.find(p =>
        p.hop === hop - 1 && p.torus.void.linkedVoids.includes(result.torus.torus_id));
      const parentId = parent?.torus.torus_id ?? entry.torus.torus_id;
      parentByHop.set(result.torus.torus_id, parentId);

      events.push({
        type: 'void_hop',
        tAnim: cursor,
        torusId: parentId,
        targetTorusId: result.torus.torus_id,
        hop,
        label: `void link: ${byId.get(parentId)?.domain} → ${result.torus.domain} (jump ${hop})`,
      });
      events.push({
        type: 'void_pulse',
        tAnim: cursor + pace(450),
        torusId: result.torus.torus_id,
        hop,
        label: `${result.torus.domain} zero point routes the query`,
      });
      result.stations.forEach((s, i) => {
        events.push({
          type: 'station_activate',
          tAnim: cursor + pace(650 + i * 180),
          torusId: result.torus.torus_id,
          stationId: s.station.id,
          score: s.score,
          hop,
          label: `station ${result.torus.domain} ${s.station.ring}.${s.station.tube} answers from bit-state (score ${s.score.toFixed(2)})`,
        });
      });
    }
    cursor += pace(1250);
  }

  const stationsConsulted = contributions.length;
  events.push({
    type: 'synthesis',
    tAnim: cursor + pace(300),
    hop: 0,
    label: stationsConsulted > 0
      ? `synthesis: ${stationsConsulted} bit-states assembled for the Caller`
      : 'synthesis: no matching bit-states in the network',
  });

  return {
    query,
    events,
    contributions,
    answer: synthesize(contributions),
    entryTorusId: entry.torus.torus_id,
    toriFlashed: activated.length,
    stationsConsulted,
    tokensRead: contributions.reduce((s, c) => s + c.tokenCount, 0),
    computeMs,
    timelineMs: cursor + pace(900),
    startedAt: performance.now(),
  };
}
