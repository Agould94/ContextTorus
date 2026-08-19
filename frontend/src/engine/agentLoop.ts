// The L1 tier: a live Claude agent that answers from the flash-query results
// AND can build its own mind — storing new bit-states, creating domains, and
// wiring void links through the MindTools contract.
//
// Bring-your-own-key: the key lives in this browser's localStorage and is
// sent only to api.anthropic.com. The static demo works without it (L0);
// with it, the mind becomes self-building.

import type Anthropic from '@anthropic-ai/sdk';
import { Network, QueryTrace, AgentAction, AgentResult } from './types';
import { MIND_TOOLS, executeMindTool, describeNetworkForAgent, MEMORY_STYLE_RULES } from './mindTools';

const KEY_STORAGE = 'contexttorus_api_key';
const MODEL_STORAGE = 'contexttorus_agent_model';

export const AGENT_MODELS = [
  { id: 'claude-opus-5', label: 'Opus 5 (most capable)' },
  { id: 'claude-sonnet-5', label: 'Sonnet 5 (balanced)' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5 (fast + cheap)' },
];

export const getApiKey = (): string => localStorage.getItem(KEY_STORAGE) ?? '';
export const setApiKey = (key: string): void => {
  if (key) localStorage.setItem(KEY_STORAGE, key);
  else localStorage.removeItem(KEY_STORAGE);
};
export const getAgentModel = (): string => localStorage.getItem(MODEL_STORAGE) ?? 'claude-opus-5';
export const setAgentModel = (model: string): void => localStorage.setItem(MODEL_STORAGE, model);

const MAX_ITERATIONS = 6;

function buildSystemPrompt(network: Network): string {
  return `You are the synthesis agent of a toroidal mind — a knowledge network of domain tori whose surface nodes ("agent stations") hold compressed bit-states, connected through zero-point void links.

${describeNetworkForAgent(network)}

Your job on each query:

1. ANSWER — completely. Your final message must BE the standalone answer to the user's question. Never let a report of your storage actions stand in for the answer (the interface shows your actions separately); if you store things, still end with the full answer itself. Lead with the direct answer in the first sentence, then supporting detail. Match length to the question. Format for scanning: short paragraphs, **bold** for the key items, and bullet lists (- ) when enumerating projects, options, or facts. Ground everything in what the network holds; if the mind truly lacks the knowledge, say exactly what is missing rather than inventing.

2. SELF-HEAL — this is the core purpose. If the provided bit-states are empty or weak, do not give up: call flash_query again with different phrasings and related topics to assemble the answer from what the mind holds elsewhere. Whenever you compose an answer that no single station already held — a roster, a status summary, a cross-domain conclusion — store that synthesized conclusion via store_bitstate, with topics matching how this question was phrased, so the same question resolves at L0 next time without you. Every answer should make the mind need you less.

3. GROW — store_bitstate for new facts the conversation produced (flash_query first to avoid duplicates), create_domain when knowledge opens a genuinely new area, link_domains when unconnected domains share topics. A routine lookup that hit well needs no growth.

4. TEND — update_bitstate when a retrieved memory is outdated or contradicted, forget_bitstate for clear duplicates or junk. Never delete identity (CRITICAL) memories.

${MEMORY_STYLE_RULES}`;
}

/**
 * Run one agent turn. Calls onNetworkUpdate as tools mutate the network so
 * the 3D view grows in real time, and returns the final result.
 */
export async function runAgentTurn(
  network: Network,
  query: string,
  trace: QueryTrace,
  onNetworkUpdate: (network: Network, action: AgentAction) => void,
  // Browser callers omit opts (localStorage); the daemon passes them.
  opts?: { apiKey?: string; model?: string },
): Promise<AgentResult> {
  const apiKey = opts?.apiKey ?? getApiKey();
  const model = opts?.model ?? getAgentModel();
  if (!apiKey) {
    return { answer: '', actions: [], model, inputTokens: 0, outputTokens: 0, refused: false, error: 'No API key configured.' };
  }

  // Lazy-load the SDK so the L0 demo never depends on it
  const sdk = await import('@anthropic-ai/sdk');
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });

  const bitStates = trace.contributions.length > 0
    ? trace.contributions.map(c => `[${c.domain} ${c.ring}.${c.tube}] ${c.excerpt}`).join('\n')
    : '(the flash query matched no stations)';

  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `Query: ${query}\n\nBit-states retrieved by the flash query:\n${bitStates}`,
    },
  ];

  const actions: AgentAction[] = [];
  let currentNetwork = network;
  let inputTokens = 0;
  let outputTokens = 0;
  let finalText = '';

  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const response = await client.messages.create({
        model,
        max_tokens: 16000,
        system: buildSystemPrompt(currentNetwork),
        tools: MIND_TOOLS,
        messages,
      });

      inputTokens += response.usage.input_tokens;
      outputTokens += response.usage.output_tokens;

      if (response.stop_reason === 'refusal') {
        return { answer: '', actions, model, inputTokens, outputTokens, refused: true };
      }

      finalText = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map(b => b.text)
        .join('\n')
        .trim() || finalText;

      const toolUses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      );
      if (response.stop_reason !== 'tool_use' || toolUses.length === 0) break;

      messages.push({ role: 'assistant', content: response.content });

      // Execute every tool call, return all results in one user message
      const results: Anthropic.ToolResultBlockParam[] = toolUses.map(tu => {
        const outcome = executeMindTool(currentNetwork, tu.name, tu.input);
        if (outcome.network) currentNetwork = outcome.network;
        if (outcome.action) {
          actions.push(outcome.action);
          onNetworkUpdate(currentNetwork, outcome.action);
        }
        return {
          type: 'tool_result',
          tool_use_id: tu.id,
          content: outcome.result,
          ...(outcome.isError ? { is_error: true } : {}),
        };
      });
      messages.push({ role: 'user', content: results });
    }

    return { answer: finalText, actions, model, inputTokens, outputTokens, refused: false };
  } catch (error: any) {
    const message =
      error instanceof sdk.AuthenticationError ? 'Invalid API key — check it in agent settings.' :
      error instanceof sdk.RateLimitError ? 'Rate limited — try again in a moment.' :
      error instanceof sdk.APIError ? `API error ${error.status}: ${error.message}` :
      String(error?.message ?? error);
    return { answer: finalText, actions, model, inputTokens, outputTokens, refused: false, error: message };
  }
}
