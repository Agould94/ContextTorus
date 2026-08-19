import { create } from 'zustand';
import axios from 'axios';
import { Network, Torus, StationNode, QueryTrace, AgentResult } from '../engine/types';
import { flashQuery, scoreStation } from '../engine/flashQuery';
import { buildDemoNetwork } from '../demo/demoNetwork';
import { runAgentTurn, getApiKey } from '../engine/agentLoop';
import { autosave, clearMind, exportMind, loadMind, parseMindFile, saveMind } from '../engine/persistence';
import { chunkText, ingestChunks } from '../engine/ingest';
import { executeMindTool } from '../engine/mindTools';
import { InterviewQuestion, SynthesisStatement, answerToBitState } from '../engine/interview';
import { EXAMPLE_QUERIES } from '../demo/demoNetwork';

const SUGGESTIONS_KEY = 'contexttorus_suggested_queries';
function loadSuggestions(): string[] {
  if (typeof window !== 'undefined' && /^\/demo\/?$/.test(window.location.pathname)) {
    return EXAMPLE_QUERIES;
  }
  try {
    const raw = localStorage.getItem(SUGGESTIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(String);
  } catch { /* fall through */ }
  return EXAMPLE_QUERIES;
}

interface SearchResult {
  node_id: string;
  content: string;
  topics: string[];
  importance: string;
  score: number;
}

export type MindSource = 'backend' | 'saved' | 'demo';

interface NetworkState {
  network: Network | null;
  demoMode: boolean;
  mindSource: MindSource;
  selectedTorus: Torus | null;
  selectedNode: StationNode | null;
  searchResults: SearchResult[];
  activeTrace: QueryTrace | null;
  isFlashing: boolean;
  agentEnabled: boolean;
  isAgentRunning: boolean;
  agentResult: AgentResult | null;
  isLoading: boolean;
  error: string | null;

  fetchNetwork: () => Promise<void>;
  selectTorus: (torusId: string) => void;
  selectNode: (node: StationNode | null) => void;
  runFlash: (query: string) => void;
  setAgentEnabled: (enabled: boolean) => void;
  clearTrace: () => void;
  search: (query: string, domains?: string[]) => Promise<void>;
  storeContext: (content: string, domain: string, topics: string[]) => Promise<void>;
  storeInterviewAnswer: (question: InterviewQuestion, answer: string) => boolean;
  storeSynthesis: (statements: SynthesisStatement[], source?: 'user' | 'agent') => number;
  forgetStation: (domain: string, ring: number, tube: number) => void;
  isConsolidating: boolean;
  consolidationLog: string[];
  consolidationPings: string[];
  suggestedQueries: string[];
  runDream: () => Promise<void>;
  importNotes: (text: string, filename: string, domain: string) => { stored: number; skipped: number };
  importMind: (fileText: string) => boolean;
  exportCurrentMind: () => void;
  resetMind: () => Promise<void>;
}

// In the Tauri desktop app there is no dev-server proxy, so talk to the MCP
// server's HTTP bridge directly. In browsers, the vite proxy handles /api.
const IS_TAURI = typeof window !== 'undefined' &&
  ('__TAURI_INTERNALS__' in window || window.location.hostname === 'tauri.localhost');
const API_BASE = IS_TAURI ? 'http://localhost:8000/api' : '/api';

// The public portfolio demo route: always the seeded sample mind, fully
// ephemeral (no persistence, no backend probing, no onboarding), so visitors
// interact immediately and nothing they do touches stored data.
export const IS_DEMO_ROUTE = typeof window !== 'undefined' &&
  /^\/demo\/?$/.test(window.location.pathname);

function tokenizeTopics(query: string): Set<string> {
  return new Set(
    query.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
      .filter(w => w.length > 2)
      .map(w => w.replace(/(ings?|ies|ed|es|s)$/, ''))
  );
}

export const useNetworkStore = create<NetworkState>((set, get) => ({
  network: null,
  demoMode: true,
  mindSource: 'demo',
  selectedTorus: null,
  selectedNode: null,
  searchResults: [],
  activeTrace: null,
  isFlashing: false,
  agentEnabled: !!getApiKey(),
  isAgentRunning: false,
  agentResult: null,
  isLoading: false,
  error: null,

  fetchNetwork: async () => {
    set({ isLoading: true, error: null });
    if (IS_DEMO_ROUTE) {
      set({ network: buildDemoNetwork(), demoMode: true, mindSource: 'demo', isLoading: false });
      return;
    }
    try {
      const response = await axios.get(`${API_BASE}/visualization/network`, { timeout: 2500 });
      // Trust the response only if it is actually a network. In the Tauri
      // webview (and behind some hosts) unknown routes return index.html
      // with a 200 — an HTML string is not a backend.
      const data = response.data;
      if (data && Array.isArray(data.tori) && data.stats) {
        set({ network: data, demoMode: false, mindSource: 'backend', isLoading: false });
        return;
      }
    } catch {
      // No backend — fall through to the local mind
    }
    // Your persisted mind, if one exists; otherwise the demo seed
    const saved = await loadMind();
    if (saved) {
      set({ network: saved, demoMode: true, mindSource: 'saved', isLoading: false });
    } else {
      set({ network: buildDemoNetwork(), demoMode: true, mindSource: 'demo', isLoading: false });
    }
  },

  selectTorus: (torusId: string) => {
    const { network, selectedTorus } = get();
    if (network) {
      // Clicking the already-selected domain deselects it
      if (selectedTorus?.torus_id === torusId) {
        set({ selectedTorus: null });
        return;
      }
      const torus = network.tori.find(t => t.torus_id === torusId) || null;
      set({ selectedTorus: torus });
    }
  },

  selectNode: (node: StationNode | null) => {
    set({ selectedNode: node });
  },

  runFlash: (query: string) => {
    const network = get().network;
    if (!network || !query.trim()) return;

    const trace = flashQuery(network, query.trim());

    // Time layer: touch every station that answered — access recency feeds
    // future routing and the freshness glow.
    let touched = network;
    if (trace.contributions.length > 0) {
      const now = Date.now();
      const hitIds = new Set(trace.contributions.map(c => c.stationId));
      touched = {
        ...network,
        tori: network.tori.map(t =>
          t.nodes.some(n => hitIds.has(n.id))
            ? {
                ...t,
                nodes: t.nodes.map(n =>
                  hitIds.has(n.id)
                    ? { ...n, lastAccessedAt: now, accessCount: (n.accessCount ?? 0) + 1 }
                    : n
                ),
              }
            : t
        ),
      };
    }

    // Zoom back out: a flash is a whole-network event, so release any domain
    // focus and let the camera pull back to watch the propagation.
    set({ network: touched, activeTrace: trace, isFlashing: true, selectedNode: null, selectedTorus: null, agentResult: null });

    // Release the "flashing" flag when the animation timeline completes.
    window.setTimeout(() => {
      if (get().activeTrace === trace) {
        set({ isFlashing: false });
      }
    }, trace.timelineMs + 200);

    // L1 tier: hand the flash results to the live agent, which answers
    // properly and may grow the mind through MindTools.
    if (get().agentEnabled && getApiKey()) {
      set({ isAgentRunning: true });
      runAgentTurn(touched, query.trim(), trace, (updatedNetwork) => {
        // Live growth: re-render the constellation as each tool lands
        set({ network: updatedNetwork });
      }).then(result => {
        if (get().activeTrace === trace) {
          set({ agentResult: result, isAgentRunning: false });
        }
      });
    }
  },

  setAgentEnabled: (enabled: boolean) => {
    set({ agentEnabled: enabled });
  },

  clearTrace: () => {
    set({ activeTrace: null, isFlashing: false, agentResult: null, isAgentRunning: false });
  },

  search: async (query: string, domains?: string[]) => {
    const { network, demoMode } = get();
    set({ isLoading: true });

    if (!demoMode) {
      try {
        const response = await axios.post(`${API_BASE}/context/search`, {
          query, domains: domains || [], max_results: 20,
        });
        set({ searchResults: response.data.results, isLoading: false });
        return;
      } catch (error: any) {
        set({ error: error.message });
      }
    }

    // Client-side search over bit-states (the L0 tier).
    if (network) {
      const stems = tokenizeTopics(query);
      const results: SearchResult[] = network.tori
        .filter(t => !domains || domains.length === 0 || domains.includes(t.domain))
        .flatMap(t => t.nodes
          .map(n => ({ node: n, score: scoreStation(n, stems) }))
          .filter(r => r.score > 0)
          .map(r => ({
            node_id: r.node.id,
            content: r.node.compressedContext ?? '',
            topics: r.node.topics,
            importance: r.node.importance,
            score: Math.min(r.score / 2.5, 1),
          })))
        .sort((a, b) => b.score - a.score)
        .slice(0, 20);
      set({ searchResults: results, isLoading: false });
    } else {
      set({ isLoading: false });
    }
  },

  storeContext: async (content: string, domain: string, topics: string[]) => {
    const { network, demoMode } = get();

    if (!demoMode) {
      try {
        await axios.post(`${API_BASE}/context/store`, {
          content, domain, topics, importance: 'MEDIUM',
        });
        get().fetchNetwork();
        return;
      } catch (error: any) {
        set({ error: error.message });
        return;
      }
    }

    // Demo mode: teach the mind in-memory — place the new bit-state on the
    // matching torus at the first empty station adjacent to existing content.
    if (!network) return;
    const torus = network.tori.find(t => t.domain === domain);
    if (!torus) return;

    const empty = torus.nodes.find(n => !n.hasContent);
    if (!empty) return;

    const updatedNode: StationNode = {
      ...empty,
      hasContent: true,
      topics,
      importance: 'MEDIUM',
      tokenCount: Math.max(40, Math.round(content.split(/\s+/).length * 1.3)),
      compressedContext: `[S] ${content}`,
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      accessCount: 0,
      source: 'user',
    };

    const updatedTorus: Torus = {
      ...torus,
      nodes: torus.nodes.map(n => (n.id === empty.id ? updatedNode : n)),
      stats: {
        ...torus.stats,
        nodesWithContent: torus.stats.nodesWithContent + 1,
        totalTokens: torus.stats.totalTokens + updatedNode.tokenCount,
      },
    };

    set({
      network: {
        ...network,
        tori: network.tori.map(t => (t.torus_id === torus.torus_id ? updatedTorus : t)),
        stats: {
          ...network.stats,
          total_tokens: network.stats.total_tokens + updatedNode.tokenCount,
          total_stations: network.stats.total_stations + 1,
        },
      },
    });
  },

  storeInterviewAnswer: (question: InterviewQuestion, answer: string) => {
    const network = get().network;
    if (!network || !answer.trim()) return false;
    const bitState = answerToBitState(question, answer);
    const outcome = executeMindTool(network, 'store_bitstate', { ...bitState, source: 'user' });
    if (outcome.network) {
      set({ network: outcome.network });
      return true;
    }
    return false;
  },

  storeSynthesis: (statements: SynthesisStatement[], source: 'user' | 'agent' = 'agent') => {
    let network = get().network;
    if (!network) return 0;
    let stored = 0;
    for (const s of statements) {
      const outcome = executeMindTool(network, 'store_bitstate', {
        domain: 'personal',
        content: s.content,
        topics: s.topics,
        importance: 'CRITICAL',
        source,
      });
      if (outcome.network) {
        network = outcome.network;
        stored++;
      }
    }
    if (stored > 0) set({ network });
    return stored;
  },

  forgetStation: (domain: string, ring: number, tube: number) => {
    const network = get().network;
    if (!network) return;
    const outcome = executeMindTool(network, 'forget_bitstate', { domain, ring, tube });
    if (outcome.network) {
      set({ network: outcome.network, selectedNode: null });
    }
  },

  isConsolidating: false,
  consolidationLog: [],
  consolidationPings: [],
  suggestedQueries: loadSuggestions(),

  runDream: async () => {
    const network = get().network;
    if (!network || get().isConsolidating) return;
    set({ isConsolidating: true, consolidationLog: ['the mind begins to dream…'], consolidationPings: [] });
    const { runConsolidation } = await import('../engine/consolidate');
    const report = await runConsolidation(network, {
      onDomain: (_domain, stationIds) => set({ consolidationPings: stationIds }),
      onLog: line => set(s => ({ consolidationLog: [...s.consolidationLog, line] })),
      onNetwork: updated => set({ network: updated }),
    });
    if (report.suggestedQueries.length > 0) {
      try { localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(report.suggestedQueries)); } catch { /* ignore */ }
    }
    set(s => ({
      isConsolidating: false,
      consolidationPings: [],
      suggestedQueries: report.suggestedQueries.length > 0 ? report.suggestedQueries : s.suggestedQueries,
      consolidationLog: [
        ...s.consolidationLog,
        `— done: ${report.domainsReviewed} domains reviewed, ${report.actionsApplied} actions applied${report.errors ? `, ${report.errors} errors` : ''}`,
      ],
    }));
  },

  importNotes: (text: string, filename: string, domain: string) => {
    const network = get().network;
    if (!network) return { stored: 0, skipped: 0 };
    const chunks = chunkText(text, filename);
    const result = ingestChunks(network, domain, chunks);
    if (result.stored > 0) {
      set({ network: result.network, mindSource: get().mindSource === 'backend' ? 'backend' : 'saved' });
    }
    return { stored: result.stored, skipped: result.skipped };
  },

  importMind: (fileText: string) => {
    const network = parseMindFile(fileText);
    if (!network) return false;
    set({ network, mindSource: 'saved', selectedTorus: null, selectedNode: null, activeTrace: null });
    void saveMind(network);
    return true;
  },

  exportCurrentMind: () => {
    const network = get().network;
    if (network) exportMind(network);
  },

  resetMind: async () => {
    await clearMind();
    set({
      network: buildDemoNetwork(),
      mindSource: 'demo',
      selectedTorus: null,
      selectedNode: null,
      activeTrace: null,
      agentResult: null,
    });
  },
}));

// ---------------------------------------------------------------------------
// Autosave — every mutation of the local mind persists to IndexedDB.
// Backend-sourced networks are the backend's responsibility, not ours.
// ---------------------------------------------------------------------------
let lastSavedNetwork: Network | null = null;
useNetworkStore.subscribe((state) => {
  if (
    !IS_DEMO_ROUTE &&
    state.network &&
    state.network !== lastSavedNetwork &&
    state.mindSource !== 'backend'
  ) {
    lastSavedNetwork = state.network;
    autosave(state.network);
  }
});
