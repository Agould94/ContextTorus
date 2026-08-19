// Shared types for the toroidal mind: network shapes mirror the backend's
// to_visualization_data() contract; trace types describe a flash query.

export interface StationNode {
  id: string;
  x: number;
  y: number;
  z: number;
  ring: number;
  tube: number;
  hasContent: boolean;
  topics: string[];
  importance: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  tokenCount: number;
  compressedContext?: string;
  // Time layer — memories have age. Epoch ms; absent on legacy data = old.
  createdAt?: number;
  lastAccessedAt?: number;
  accessCount?: number;
  // Provenance — who wrote this memory
  source?: 'seed' | 'user' | 'agent' | 'import';
}

export interface Torus {
  torus_id: string;
  domain: string;
  domain_tags: string[];
  color: string;
  // World-space placement of this torus in the constellation
  position: [number, number, number];
  rotation: [number, number, number];
  geometry: {
    majorRadius: number;
    minorRadius: number;
    ringDivisions: number;
    tubeDivisions: number;
  };
  nodes: StationNode[];
  void: {
    id: string;
    linkedVoids: string[]; // torus_ids
  };
  stats: {
    totalNodes: number;
    nodesWithContent: number;
    totalTokens: number;
  };
}

export interface VoidLink {
  source: string; // torus_id
  target: string; // torus_id
}

export interface Network {
  network_id: string;
  user_id: string;
  tori: Torus[];
  voidLinks: VoidLink[];
  stats: {
    total_tori: number;
    total_tokens: number;
    total_stations: number;
  };
}

// ---------------------------------------------------------------------------
// Flash query trace
// ---------------------------------------------------------------------------

export type TraceEventType =
  | 'caller_dispatch'   // the Caller fires the prompt into the entry zero point
  | 'void_pulse'        // a zero point activates and routes
  | 'void_hop'          // pulse travels a void link to another torus
  | 'station_activate'  // an agent station answers from its bit-state
  | 'synthesis';        // answers converge back to the Caller

export interface TraceEvent {
  type: TraceEventType;
  tAnim: number;          // ms offset on the animation timeline
  torusId?: string;
  targetTorusId?: string; // for void_hop
  stationId?: string;
  score?: number;
  hop: number;            // 0 = entry torus, 1 = one void jump away, ...
  label: string;          // human-readable line for the trace inspector
}

export interface StationContribution {
  stationId: string;
  torusId: string;
  domain: string;
  ring: number;
  tube: number;
  score: number;
  excerpt: string;
  tokenCount: number;
}

// ---------------------------------------------------------------------------
// Agentic creation (L1 tier — live LLM with mind-building tools)
// ---------------------------------------------------------------------------

export interface AgentAction {
  tool: string;
  label: string;       // human-readable, shown in the trace inspector
  stationId?: string;
}

export interface AgentResult {
  answer: string;
  actions: AgentAction[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  refused: boolean;
  error?: string;
}

export interface QueryTrace {
  query: string;
  events: TraceEvent[];
  contributions: StationContribution[];
  answer: string;
  entryTorusId: string;
  toriFlashed: number;
  stationsConsulted: number;
  tokensRead: number;
  computeMs: number;      // real wall-clock of the routing computation
  timelineMs: number;     // paced animation duration (for legibility)
  startedAt: number;      // performance.now() when the animation began
}
