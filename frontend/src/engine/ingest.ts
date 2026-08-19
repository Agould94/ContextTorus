// Ingestion v1 — feed the mind your actual notes.
//
// Takes markdown or plain text, chunks it semantically (headings carry topic
// context for the paragraphs under them), and lands each chunk as a bit-state
// on the target domain torus. This is the client-side sibling of the Python
// compression pipeline; the backend replaces the heuristics with LLM-assisted
// compression + embeddings at M2.

import { Network, StationNode, Torus } from './types';
import { growTorus } from '../demo/demoNetwork';

export interface IngestChunk {
  content: string;
  topics: string[];
}

export interface IngestResult {
  network: Network;
  stored: number;
  skipped: number;   // chunks that didn't fit (domain full)
}

const MAX_CHUNK_CHARS = 480;
const MIN_CHUNK_CHARS = 30;

function slugTopics(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .slice(0, 3);
}

/** Chunk markdown/plain text; headings become topic context for what follows. */
export function chunkText(raw: string, filename: string): IngestChunk[] {
  const fileTopic = filename.replace(/\.[a-z0-9]+$/i, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  const chunks: IngestChunk[] = [];
  let headingTopics: string[] = [];

  const blocks = raw.split(/\n\s*\n/);
  for (const block of blocks) {
    const text = block.trim();
    if (!text) continue;

    const headingMatch = text.match(/^#{1,6}\s+(.+)$/m);
    if (headingMatch) {
      headingTopics = slugTopics(headingMatch[1]);
      // Content that shares the block with the heading still gets ingested
      const rest = text.replace(/^#{1,6}\s+.+$/m, '').trim();
      if (rest.length < MIN_CHUNK_CHARS) continue;
      pushChunk(chunks, rest, [fileTopic, ...headingTopics]);
      continue;
    }
    if (text.length < MIN_CHUNK_CHARS) continue;
    pushChunk(chunks, text, [fileTopic, ...headingTopics]);
  }
  return chunks;
}

function pushChunk(chunks: IngestChunk[], text: string, topics: string[]): void {
  // Collapse whitespace; split oversized blocks at sentence boundaries
  const clean = text.replace(/\s+/g, ' ').trim();
  const uniqueTopics = [...new Set(topics.filter(Boolean))].slice(0, 4);

  if (clean.length <= MAX_CHUNK_CHARS) {
    chunks.push({ content: clean, topics: uniqueTopics });
    return;
  }
  const sentences = clean.split(/(?<=[.!?])\s+/);
  let buffer = '';
  for (const s of sentences) {
    if (buffer && buffer.length + s.length > MAX_CHUNK_CHARS) {
      chunks.push({ content: buffer.trim(), topics: uniqueTopics });
      buffer = '';
    }
    buffer += s + ' ';
  }
  if (buffer.trim().length >= MIN_CHUNK_CHARS) {
    chunks.push({ content: buffer.trim(), topics: uniqueTopics });
  }
}

/**
 * Land chunks on a domain torus as bit-states. Pure — returns the new
 * network. The torus grows automatically when chunks outnumber free
 * stations; ingestion never silently drops memories.
 */
export function ingestChunks(network: Network, domain: string, chunks: IngestChunk[]): IngestResult {
  const original = network.tori.find(t => t.domain === domain);
  if (!original) return { network, stored: 0, skipped: chunks.length };

  const now = Date.now();
  let working: Torus = { ...original, nodes: [...original.nodes] };
  let stored = 0;
  let tokensAdded = 0;
  let emptyIndices = working.nodes
    .map((n, i) => (n.hasContent ? -1 : i))
    .filter(i => i >= 0);

  for (const chunk of chunks) {
    if (stored >= emptyIndices.length) {
      // Out of room — grow and re-scan for empties
      working = growTorus(working);
      working.nodes = [...working.nodes];
      emptyIndices = working.nodes
        .map((n, i) => (n.hasContent ? -1 : i))
        .filter(i => i >= 0);
      // stored counts placements since the last scan reset
      stored = 0;
    }
    const slotIndex = emptyIndices[stored];
    const slot = working.nodes[slotIndex];
    const tokenCount = Math.max(40, Math.round(chunk.content.split(/\s+/).length * 1.3));
    working.nodes[slotIndex] = {
      ...slot,
      hasContent: true,
      topics: chunk.topics,
      importance: 'MEDIUM',
      tokenCount,
      compressedContext: `[S] ${chunk.content}`,
      createdAt: now,
      lastAccessedAt: now,
      accessCount: 0,
      source: 'import',
    };
    tokensAdded += tokenCount;
    stored++;
  }

  const totalStored = chunks.length;
  const updatedTorus: Torus = {
    ...working,
    stats: {
      ...working.stats,
      totalNodes: working.nodes.length,
      nodesWithContent: original.stats.nodesWithContent + totalStored,
      totalTokens: original.stats.totalTokens + tokensAdded,
    },
  };

  return {
    network: {
      ...network,
      tori: network.tori.map(t => (t.torus_id === original.torus_id ? updatedTorus : t)),
      stats: {
        ...network.stats,
        total_tokens: network.stats.total_tokens + tokensAdded,
        total_stations: network.stats.total_stations + totalStored,
      },
    },
    stored: totalStored,
    skipped: 0,
  };
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------

const DAY = 86_400_000;

/** 1.0 = brand new, decaying toward 0 over ~a month. */
export function freshness(node: StationNode, now = Date.now()): number {
  const ref = Math.max(node.lastAccessedAt ?? 0, node.createdAt ?? 0);
  if (!ref) return 0.15; // undated legacy memories read as old
  return Math.exp(-((now - ref) / DAY) / 14);
}

export function formatAge(timestamp: number | undefined, now = Date.now()): string {
  if (!timestamp) return 'undated';
  const days = Math.floor((now - timestamp) / DAY);
  if (days < 1) {
    const hours = Math.floor((now - timestamp) / 3_600_000);
    return hours < 1 ? 'just now' : `${hours}h ago`;
  }
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return months < 12 ? `${months}mo ago` : `${Math.floor(months / 12)}y ago`;
}
