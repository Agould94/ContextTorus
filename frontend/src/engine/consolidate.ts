// Consolidation — the mind dreams.
//
// A visible maintenance run: domain by domain, every memory is pinged through
// the zero point and reviewed by the agent, which proposes merges, rewrites,
// re-weighting, and forgetting. Actions apply through the same MindTools
// executor as every other write, so provenance and stats stay consistent.
// The caller receives events as they happen — the 3D view lights up the
// stations under review, and the panel streams the log.

import { Network, AgentAction } from './types';
import { executeMindTool, MEMORY_STYLE_RULES } from './mindTools';
import { getApiKey, getAgentModel } from './agentLoop';

export interface ConsolidationCallbacks {
  onDomain: (domain: string, stationIds: string[]) => void;
  onLog: (line: string) => void;
  onNetwork: (network: Network, action: AgentAction) => void;
}

export interface ConsolidationReport {
  domainsReviewed: number;
  actionsApplied: number;
  errors: number;
  suggestedQueries: string[];
}

const QUERIES_TOOL = {
  name: 'propose_queries',
  description: 'Propose the best questions the user could ask their mind right now.',
  input_schema: {
    type: 'object' as const,
    properties: {
      queries: {
        type: 'array',
        items: { type: 'string' },
        description: '5 short questions, each answerable from memories that actually exist',
      },
    },
    required: ['queries'],
  },
};

const ACTIONS_TOOL = {
  name: 'propose_actions',
  description: 'Propose maintenance actions for this domain\'s memories. Propose nothing if the domain is already clean.',
  input_schema: {
    type: 'object' as const,
    properties: {
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['rewrite', 'reweight', 'forget', 'merge'] },
            ring: { type: 'number', description: 'Target station ring (for rewrite/reweight/forget; for merge, the station that survives)' },
            tube: { type: 'number' },
            merge_with: {
              type: 'array',
              items: { type: 'object', properties: { ring: { type: 'number' }, tube: { type: 'number' } }, required: ['ring', 'tube'] },
              description: 'For merge: the stations absorbed into the surviving one (they are forgotten)',
            },
            content: { type: 'string', description: 'New content for rewrite/merge' },
            topics: { type: 'array', items: { type: 'string' } },
            importance: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
            reason: { type: 'string', description: 'One short line: why' },
          },
          required: ['type', 'ring', 'tube', 'reason'],
        },
      },
    },
    required: ['actions'],
  },
};

export async function runConsolidation(
  network: Network,
  cb: ConsolidationCallbacks,
  // Browser callers omit opts (key/model come from localStorage); the daemon
  // passes them explicitly since Node has no localStorage.
  opts?: { apiKey?: string; model?: string },
): Promise<ConsolidationReport> {
  const apiKey = opts?.apiKey ?? getApiKey();
  const model = opts?.model ?? getAgentModel();
  if (!apiKey) return { domainsReviewed: 0, actionsApplied: 0, errors: 1, suggestedQueries: [] };
  const sdk = await import('@anthropic-ai/sdk');
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });

  let current = network;
  let domainsReviewed = 0;
  let actionsApplied = 0;
  let errors = 0;

  for (const torusSnapshot of network.tori) {
    // Re-read the torus from the evolving network
    const torus = current.tori.find(t => t.torus_id === torusSnapshot.torus_id);
    if (!torus) continue;
    const memories = torus.nodes.filter(n => n.hasContent);
    if (memories.length < 2) continue;

    domainsReviewed++;
    cb.onDomain(torus.domain, memories.map(m => m.id));
    cb.onLog(`⟡ ${torus.domain}: reviewing ${memories.length} memories through the zero point`);

    const listing = memories.map(n =>
      `[${n.ring}.${n.tube} | ${n.importance} | ${n.source ?? 'seed'} | recalled ${n.accessCount ?? 0}×] ${(n.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '')}`
    ).join('\n');

    try {
      const response = await client.messages.create({
        model,
        max_tokens: 16000,
        system:
          `You are the consolidation process of a personal knowledge mind — its sleep. You review one domain's memories and propose maintenance:\n` +
          `- merge: near-duplicates or fragments that belong together become one denser memory (survivor keeps the merged content; the rest are forgotten)\n` +
          `- rewrite: stale, vague, or badly-formatted memories restated cleanly\n` +
          `- reweight: importance corrected — much-recalled knowledge promoted, trivia demoted\n` +
          `- forget: junk, boilerplate from over-eager ingestion, or plainly wrong content\n` +
          `Be conservative: never merge distinct facts, never forget anything that could matter, never touch CRITICAL identity memories except to strengthen them. A clean domain gets an empty action list. At most 8 actions. ${MEMORY_STYLE_RULES}`,
        tools: [ACTIONS_TOOL],
        tool_choice: { type: 'tool', name: 'propose_actions' },
        messages: [{ role: 'user', content: `Domain "${torus.domain}":\n${listing}` }],
      });

      const toolUse = response.content.find(b => b.type === 'tool_use') as { input?: any } | undefined;
      const actions: any[] = toolUse?.input?.actions ?? [];
      if (actions.length === 0) {
        cb.onLog(`  ${torus.domain} is clean — nothing to do`);
        continue;
      }

      for (const a of actions.slice(0, 8)) {
        const addr = { domain: torus.domain, ring: Number(a.ring), tube: Number(a.tube) };
        let outcome;
        if (a.type === 'forget') {
          outcome = executeMindTool(current, 'forget_bitstate', addr);
        } else if (a.type === 'rewrite' || a.type === 'reweight') {
          outcome = executeMindTool(current, 'update_bitstate', {
            ...addr, content: a.content, topics: a.topics, importance: a.importance,
          });
        } else if (a.type === 'merge' && Array.isArray(a.merge_with) && a.content) {
          outcome = executeMindTool(current, 'update_bitstate', {
            ...addr, content: a.content, topics: a.topics, importance: a.importance,
          });
          if (outcome.network) {
            current = outcome.network;
            cb.onNetwork(current, { tool: 'consolidate', label: `merged into ${torus.domain} ${addr.ring}.${addr.tube}` });
          }
          for (const src of a.merge_with) {
            const f = executeMindTool(current, 'forget_bitstate', { domain: torus.domain, ring: Number(src.ring), tube: Number(src.tube) });
            if (f.network) {
              current = f.network;
              actionsApplied++;
            }
          }
          actionsApplied++;
          cb.onLog(`  merge → ${addr.ring}.${addr.tube}: ${a.reason}`);
          continue;
        } else {
          continue;
        }

        if (outcome.network) {
          current = outcome.network;
          actionsApplied++;
          cb.onNetwork(current, { tool: 'consolidate', label: `${a.type} ${torus.domain} ${addr.ring}.${addr.tube}` });
          cb.onLog(`  ${a.type} ${addr.ring}.${addr.tube}: ${a.reason}`);
        } else if (outcome.isError) {
          cb.onLog(`  skipped ${a.type} ${addr.ring}.${addr.tube}: ${outcome.result}`);
        }
      }
    } catch (e: any) {
      errors++;
      cb.onLog(`  ${torus.domain} failed: ${e?.message ?? e}`);
    }
  }

  // Final step of the dream: refresh the suggested questions so the query
  // bar offers the most relevant asks for the mind as it now stands.
  let suggestedQueries: string[] = [];
  try {
    cb.onLog('⟡ composing the questions worth asking now…');
    const overview = current.tori
      .flatMap(t => t.nodes.filter(n => n.hasContent).map(n =>
        `[${t.domain}] ${(n.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '').slice(0, 140)}`))
      .slice(0, 80)
      .join('\n');
    const response = await client.messages.create({
      model,
      max_tokens: 8000,
      system:
        'You write the suggested questions shown above a personal mind\'s query bar — the 5 most useful things its owner could ask right now. ' +
        'Ground every question in memories that actually exist below; favor questions that span domains, surface recent knowledge, or would genuinely help the owner today. ' +
        'Short, natural, first-person-friendly phrasing ("What did I decide about…", "Where does … stand?"). Never suggest a question the mind cannot answer.',
      tools: [QUERIES_TOOL],
      tool_choice: { type: 'tool', name: 'propose_queries' },
      messages: [{ role: 'user', content: `The mind's memories:\n${overview}` }],
    });
    const toolUse = response.content.find(b => b.type === 'tool_use') as { input?: any } | undefined;
    suggestedQueries = (toolUse?.input?.queries ?? []).map(String).filter(Boolean).slice(0, 5);
    if (suggestedQueries.length > 0) cb.onLog(`  refreshed ${suggestedQueries.length} suggested questions`);
  } catch {
    cb.onLog('  question refresh failed — keeping the old suggestions');
  }

  return { domainsReviewed, actionsApplied, errors, suggestedQueries };
}
