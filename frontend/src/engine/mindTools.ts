// MindTools — the tool contract through which an agent builds its own mind.
//
// The agent doesn't just read the network: it can store new bit-states,
// create whole new domains, and wire void links. This module defines the
// tool schemas (Anthropic tool-use format) and executes them against the
// in-browser network. The backend implements the same contract at M3, so
// the agent's capabilities are identical in demo and full deployments.

import { Network, StationNode, Torus, AgentAction } from './types';
import { flashQuery } from './flashQuery';
import { EXTRA_COLORS, DOMAIN_COLORS, growTorus, makeEmptyTorus, needsGrowth, relayoutConstellation } from '../demo/demoNetwork';

/**
 * The memory style contract — baked into every prompt that writes memories.
 * Full rationale in MEMORY_FORMAT.md at the repo root.
 */
export const MEMORY_STYLE_RULES =
  'Memory style rules: one fact per memory, stated as a dense self-contained sentence that makes sense with zero surrounding context. ' +
  'Lead with the subject ("Project X uses…", "The user prefers…") — never bare pronouns. ' +
  'Use absolute dates ("in March 2026"), never relative ones ("last month"). ' +
  'State facts, not hedges; if something is uncertain, say who believes it. ' +
  'Prefer updating or replacing an outdated memory over storing a contradicting duplicate.';

export const MIND_TOOLS = [
  {
    name: 'flash_query',
    description:
      'Query the toroidal knowledge network. Routes through zero points and returns the bit-states of the best-matching agent stations. Call this when you need knowledge the current context does not already contain, or to check whether the mind already knows something before storing it.',
    input_schema: {
      type: 'object' as const,
      properties: {
        query: { type: 'string', description: 'Natural-language question to route through the network' },
      },
      required: ['query'],
    },
  },
  {
    name: 'store_bitstate',
    description:
      'Store a new compressed bit-state on an agent station in a domain torus. Call this when the conversation surfaced a fact, insight, preference, or conclusion worth remembering — new knowledge the network does not already hold. Write content as one dense, self-contained sentence.',
    input_schema: {
      type: 'object' as const,
      properties: {
        domain: { type: 'string', description: 'Existing domain name to store into (e.g. "technical"). Create the domain first if it does not exist.' },
        content: { type: 'string', description: 'The compressed knowledge, one dense sentence' },
        topics: { type: 'array', items: { type: 'string' }, description: '2-4 lowercase topic tags for routing' },
        importance: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], description: 'How central this knowledge is' },
      },
      required: ['domain', 'content', 'topics'],
    },
  },
  {
    name: 'create_domain',
    description:
      'Create a new domain torus in the network. Call this when knowledge genuinely does not fit any existing domain — a new area of the mind. Use a short lowercase name. Always link it to at least one related existing domain so flash queries can reach it.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Short lowercase domain name, e.g. "philosophy"' },
        linked_domains: { type: 'array', items: { type: 'string' }, description: 'Existing domain names to void-link to' },
      },
      required: ['name', 'linked_domains'],
    },
  },
  {
    name: 'update_bitstate',
    description:
      'Rewrite an existing memory in place — its content, topics, and/or importance. Call this when knowledge changed or a memory is stale, instead of storing a contradicting duplicate. Address the station by domain + ring + tube (shown in flash results and browse_domain).',
    input_schema: {
      type: 'object' as const,
      properties: {
        domain: { type: 'string' },
        ring: { type: 'number' },
        tube: { type: 'number' },
        content: { type: 'string', description: 'New content (omit to keep)' },
        topics: { type: 'array', items: { type: 'string' }, description: 'New topics (omit to keep)' },
        importance: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], description: 'New importance (omit to keep)' },
      },
      required: ['domain', 'ring', 'tube'],
    },
  },
  {
    name: 'forget_bitstate',
    description:
      'Erase a memory from the mind — the station becomes empty and available again. Use for duplicates, junk from over-eager ingestion, or knowledge that is simply wrong. Prefer update_bitstate when the memory is merely outdated.',
    input_schema: {
      type: 'object' as const,
      properties: {
        domain: { type: 'string' },
        ring: { type: 'number' },
        tube: { type: 'number' },
      },
      required: ['domain', 'ring', 'tube'],
    },
  },
  {
    name: 'link_domains',
    description:
      'Create a bidirectional void link between two existing domains. Call this when you notice two domains share topics but are not yet connected, so flash queries can hop between them.',
    input_schema: {
      type: 'object' as const,
      properties: {
        domain_a: { type: 'string' },
        domain_b: { type: 'string' },
      },
      required: ['domain_a', 'domain_b'],
    },
  },
];

// ---------------------------------------------------------------------------
// Executor — pure functions over the network; the store applies the results
// ---------------------------------------------------------------------------

export interface ToolOutcome {
  result: string;          // text returned to the model
  network?: Network;       // updated network, when the tool mutated it
  action?: AgentAction;    // human-readable record for the trace UI
  isError?: boolean;
}

function findTorus(network: Network, domain: string): Torus | undefined {
  return network.tori.find(t => t.domain === domain.toLowerCase().trim());
}

function summarizeNetwork(network: Network): string {
  return network.tori
    .map(t => `${t.domain} (${t.stats.nodesWithContent} stations, links: ${t.void.linkedVoids.map(v => v.replace('torus_', '')).join(', ') || 'none'})`)
    .join('; ');
}

export function describeNetworkForAgent(network: Network): string {
  return `Current domains: ${summarizeNetwork(network)}. Total: ${network.stats.total_stations} agent stations, ${network.voidLinks.length} void links.`;
}

export function executeMindTool(network: Network, name: string, input: any): ToolOutcome {
  switch (name) {
    case 'flash_query': {
      const trace = flashQuery(network, String(input.query ?? ''));
      if (trace.contributions.length === 0) {
        return { result: 'No matching bit-states found in the network for this query.' };
      }
      const excerpts = trace.contributions
        .map(c => `[${c.domain} ${c.ring}.${c.tube} score=${c.score.toFixed(2)}] ${c.excerpt}`)
        .join('\n');
      return {
        result: `Flashed ${trace.toriFlashed} domains, ${trace.stationsConsulted} stations answered:\n${excerpts}`,
        action: { tool: 'flash_query', label: `flashed the network: "${input.query}"` },
      };
    }

    case 'store_bitstate': {
      let torus = findTorus(network, String(input.domain ?? ''));
      if (!torus) {
        return {
          result: `Error: domain "${input.domain}" does not exist. Existing domains: ${network.tori.map(t => t.domain).join(', ')}. Use create_domain first.`,
          isError: true,
        };
      }
      // Never drop a memory for lack of room — the torus grows instead
      let grew = false;
      if (needsGrowth(torus) || !torus.nodes.some(n => !n.hasContent)) {
        torus = growTorus(torus);
        grew = true;
      }
      const empty = torus.nodes.find(n => !n.hasContent);
      if (!empty) {
        return { result: `Error: domain "${torus.domain}" has no free stations.`, isError: true };
      }
      const importance = (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(input.importance) ? input.importance : 'MEDIUM') as StationNode['importance'];
      const source = (['seed', 'user', 'agent', 'import'].includes(input.source) ? input.source : 'agent') as StationNode['source'];
      const content = String(input.content ?? '').trim();
      const topics: string[] = Array.isArray(input.topics) ? input.topics.map(String) : [];
      const tokenCount = Math.max(40, Math.round(content.split(/\s+/).length * 1.3));

      const updatedNode: StationNode = {
        ...empty,
        hasContent: true,
        topics,
        importance,
        tokenCount,
        compressedContext: content.startsWith('[') ? content : `[S] ${content}`,
        createdAt: Date.now(),
        lastAccessedAt: Date.now(),
        accessCount: 0,
        source,
      };
      const updatedTorus: Torus = {
        ...torus,
        nodes: torus.nodes.map(n => (n.id === empty.id ? updatedNode : n)),
        stats: {
          ...torus.stats,
          nodesWithContent: torus.stats.nodesWithContent + 1,
          totalTokens: torus.stats.totalTokens + tokenCount,
        },
      };
      return {
        result: `Stored bit-state at station ${torus.domain} ${empty.ring}.${empty.tube}.${grew ? ` The ${torus.domain} torus grew to ${torus.geometry.ringDivisions} rings to make room.` : ''}`,
        network: {
          ...network,
          tori: network.tori.map(t => (t.torus_id === torus.torus_id ? updatedTorus : t)),
          stats: {
            ...network.stats,
            total_tokens: network.stats.total_tokens + tokenCount,
            total_stations: network.stats.total_stations + 1,
          },
        },
        action: { tool: 'store_bitstate', label: `stored bit-state at ${torus.domain} ${empty.ring}.${empty.tube}`, stationId: updatedNode.id },
      };
    }

    case 'create_domain': {
      const name = String(input.name ?? '').toLowerCase().trim().replace(/[^a-z0-9_-]/g, '');
      if (!name) return { result: 'Error: invalid domain name.', isError: true };
      if (findTorus(network, name)) {
        return { result: `Error: domain "${name}" already exists.`, isError: true };
      }
      const links: string[] = (Array.isArray(input.linked_domains) ? input.linked_domains : [])
        .map((d: any) => String(d).toLowerCase().trim())
        .filter((d: string) => !!findTorus(network, d));
      if (links.length === 0) {
        return {
          result: `Error: linked_domains must name at least one existing domain (${network.tori.map(t => t.domain).join(', ')}).`,
          isError: true,
        };
      }
      const used = new Set(network.tori.map(t => t.color));
      const color = EXTRA_COLORS.find(c => !used.has(c)) ?? DOMAIN_COLORS.technical ?? '#8b5cf6';
      const newTorus = makeEmptyTorus(name, links, color);

      // Wire reciprocal links and rebuild the link list
      const tori = relayoutConstellation([
        ...network.tori.map(t =>
          links.includes(t.domain)
            ? { ...t, void: { ...t.void, linkedVoids: [...t.void.linkedVoids, newTorus.torus_id] } }
            : t
        ),
        newTorus,
      ]);
      const voidLinks = rebuildVoidLinks(tori);

      return {
        result: `Created domain "${name}" linked to ${links.join(', ')}. The constellation re-arranged to make room.`,
        network: {
          ...network,
          tori,
          voidLinks,
          stats: { ...network.stats, total_tori: tori.length },
        },
        action: { tool: 'create_domain', label: `created domain "${name}" ← linked to ${links.join(', ')}` },
      };
    }

    case 'update_bitstate': {
      const torus = findTorus(network, String(input.domain ?? ''));
      const node = torus?.nodes.find(n => n.ring === Number(input.ring) && n.tube === Number(input.tube));
      if (!torus || !node || !node.hasContent) {
        return { result: `Error: no memory at ${input.domain} ${input.ring}.${input.tube}.`, isError: true };
      }
      const content = input.content != null ? String(input.content).trim() : undefined;
      const newTokens = content ? Math.max(40, Math.round(content.split(/\s+/).length * 1.3)) : node.tokenCount;
      const updatedNode: StationNode = {
        ...node,
        compressedContext: content ? (content.startsWith('[') ? content : `[S] ${content}`) : node.compressedContext,
        topics: Array.isArray(input.topics) ? input.topics.map(String).slice(0, 4) : node.topics,
        importance: (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(input.importance) ? input.importance : node.importance) as StationNode['importance'],
        tokenCount: newTokens,
        lastAccessedAt: Date.now(),
      };
      const updatedTorus: Torus = {
        ...torus,
        nodes: torus.nodes.map(n => (n.id === node.id ? updatedNode : n)),
        stats: { ...torus.stats, totalTokens: torus.stats.totalTokens - node.tokenCount + newTokens },
      };
      return {
        result: `Updated memory at ${torus.domain} ${node.ring}.${node.tube}.`,
        network: {
          ...network,
          tori: network.tori.map(t => (t.torus_id === torus.torus_id ? updatedTorus : t)),
          stats: { ...network.stats, total_tokens: network.stats.total_tokens - node.tokenCount + newTokens },
        },
        action: { tool: 'update_bitstate', label: `updated ${torus.domain} ${node.ring}.${node.tube}`, stationId: node.id },
      };
    }

    case 'forget_bitstate': {
      const torus = findTorus(network, String(input.domain ?? ''));
      const node = torus?.nodes.find(n => n.ring === Number(input.ring) && n.tube === Number(input.tube));
      if (!torus || !node || !node.hasContent) {
        return { result: `Error: no memory at ${input.domain} ${input.ring}.${input.tube}.`, isError: true };
      }
      const cleared: StationNode = {
        ...node,
        hasContent: false,
        compressedContext: undefined,
        topics: [],
        importance: 'LOW',
        tokenCount: 0,
        createdAt: undefined,
        lastAccessedAt: undefined,
        accessCount: 0,
        source: undefined,
      };
      const updatedTorus: Torus = {
        ...torus,
        nodes: torus.nodes.map(n => (n.id === node.id ? cleared : n)),
        stats: {
          ...torus.stats,
          nodesWithContent: torus.stats.nodesWithContent - 1,
          totalTokens: torus.stats.totalTokens - node.tokenCount,
        },
      };
      return {
        result: `Forgot memory at ${torus.domain} ${node.ring}.${node.tube}; station is free again.`,
        network: {
          ...network,
          tori: network.tori.map(t => (t.torus_id === torus.torus_id ? updatedTorus : t)),
          stats: {
            ...network.stats,
            total_tokens: network.stats.total_tokens - node.tokenCount,
            total_stations: network.stats.total_stations - 1,
          },
        },
        action: { tool: 'forget_bitstate', label: `forgot ${torus.domain} ${node.ring}.${node.tube}`, stationId: node.id },
      };
    }

    case 'link_domains': {
      const a = findTorus(network, String(input.domain_a ?? ''));
      const b = findTorus(network, String(input.domain_b ?? ''));
      if (!a || !b || a.torus_id === b.torus_id) {
        return { result: 'Error: both domain_a and domain_b must name distinct existing domains.', isError: true };
      }
      if (a.void.linkedVoids.includes(b.torus_id)) {
        return { result: `Domains "${a.domain}" and "${b.domain}" are already linked.` };
      }
      const tori = network.tori.map(t => {
        if (t.torus_id === a.torus_id) return { ...t, void: { ...t.void, linkedVoids: [...t.void.linkedVoids, b.torus_id] } };
        if (t.torus_id === b.torus_id) return { ...t, void: { ...t.void, linkedVoids: [...t.void.linkedVoids, a.torus_id] } };
        return t;
      });
      return {
        result: `Linked "${a.domain}" ↔ "${b.domain}".`,
        network: { ...network, tori, voidLinks: rebuildVoidLinks(tori) },
        action: { tool: 'link_domains', label: `linked ${a.domain} ↔ ${b.domain}` },
      };
    }

    default:
      return { result: `Error: unknown tool "${name}".`, isError: true };
  }
}

export function rebuildVoidLinks(tori: Torus[]): Network['voidLinks'] {
  const links: Network['voidLinks'] = [];
  const seen = new Set<string>();
  const ids = new Set(tori.map(t => t.torus_id));
  for (const t of tori) {
    for (const target of t.void.linkedVoids) {
      if (!ids.has(target)) continue;
      const key = [t.torus_id, target].sort().join('|');
      if (!seen.has(key)) {
        links.push({ source: t.torus_id, target });
        seen.add(key);
      }
    }
  }
  return links;
}
