# MVP.md — Build Plan

Goal: a **local-first desktop app** that proves the two claims in `VISION.md` on real data:

1. **Speed** — a flash query returns a correct, synthesized answer measurably faster (and with
   fewer tokens) than a naive baseline (full-context dump or flat vector-store RAG).
2. **Traceability** — every answer ships with a knowledge trace, and the 3D view animates the
   query propagating through the network in real time.

**Demo script (the definition of done):** import a folder of markdown notes / chat exports →
watch tori populate by domain → ask one cross-domain question → watch the flash propagate in 3D →
receive the answer with its knowledge trace and per-hop latency numbers, side-by-side with the
naive-RAG baseline answer and timing.

---

## Current State (audited 2026-08-10)

**Solid and kept as-is:** `backend/core/` (TorusNode/VoidNode, ContextLoop/Edge/Builder,
ContextTorus, TorusNetwork with void-BFS, bounded cross-torus search, topic scoring),
`backend/compression/` (token estimator, chunker, 4-level rule-based compressor),
`backend/storage/models.py` (Pydantic models), frontend scaffolding (Vite/React/Tailwind,
zustand store with mock network generator, Sidebar/SearchPanel/NodeTooltip).

**Missing (CLAUDE.md describes these but they don't exist):**
- `backend/api/main.py`, `routes.py`, `dependencies.py`, `run.py` — no server at all
- `backend/llm/tools.py`, `llm_interface.py` — no LLM integration
- `backend/storage/network_store.py` — no persistence; everything is in-memory only
- `frontend/src/App.tsx`, `TorusVisualization.tsx` — frontend does not build

**Known weaknesses to fix inside the MVP:**
- Compression importance/topics are regex heuristics — placement on the torus is currently
  arbitrary, so "spatial locality" isn't real yet. Embeddings fix this (M2).
- `place_context_loop` scatters a loop's edges around the whole torus rather than clustering.
- `TorusNetwork.get_context_for_llm` token accounting uses `torus.total_tokens` (wrong).
- `parallel_map_reduce` is sequential — fine until M3 makes parallelism real.

## Architecture Decisions

- **Stack stays:** Python/FastAPI backend + React/three.js frontend. Package as a desktop app
  later by wrapping in **Tauri** (webview → localhost backend); mobile is out of scope.
- **Storage:** SQLite + `sqlite-vec` for embeddings. One file on disk = the user's whole mind.
  Satisfies "local solid-state memory, no constant calls."
- **Embeddings:** local model via `fastembed` (ONNX, no GPU needed) so L0 retrieval never
  touches the network.
- **LLM calls:** Anthropic SDK. Router + synthesis use a small fast model (Haiku); ingestion-time
  compression can batch. Design `llm_interface.py` so a local model can slot in later.
- **Tiered agents (the cost model):** L0 = bit-state lookup (no call), L1 = station wake (small
  call with only that node's context), L2 = deep dive (explicitly out of MVP scope).

## Milestones

### M1 — Make it run (service layer + persistence)
- `backend/api/main.py` + `routes.py`: FastAPI app with `/api/visualization/network`,
  `/api/context/store`, `/api/context/search`, `/api/tools/execute`, `/api/ingest` — matching
  what `useNetworkStore.ts` already calls.
- `backend/storage/network_store.py`: SQLite save/load of the full network (use the existing
  `to_dict`/`from_dict` shapes).
- `backend/run.py`; `frontend/src/App.tsx` + `TorusVisualization.tsx` (tori as wireframes, nodes
  as importance-sized spheres, voids as octahedrons, void links as curved lines — render the
  existing mock network first, then live data).
- Exit criteria: `python run.py` + `npm run dev` shows a populated 3D network from disk.

### M2 — Make placement real (embeddings + ingestion)
- Add embedding generation at ingest (`fastembed`), store vectors in `sqlite-vec`.
- **Semantic placement:** position nodes on the torus by embedding similarity (nearest-neighbor
  clustering onto the ring/tube grid) so spatial locality is true, not cosmetic. Fix
  `place_context_loop` to cluster a loop's edges contiguously.
- Ingestion pipeline: folder of `.md`/chat-export JSON → chunk → compress → embed → place →
  persist. LLM-assisted topic extraction replaces the regex keyword table.
- Exit criteria: importing real notes produces tori where neighboring nodes are actually related.

### M3 — The Flash Query (the heart of the MVP)
- `backend/llm/llm_interface.py`: provider abstraction with async parallel calls.
- **Router:** embed the query → pick entry zero point(s) via domain/embedding match → select
  top-k stations locally (L0) → router LLM decides which linked voids to flash (bounded by
  `max_void_jumps` and a fan-out limit) and which stations need an L1 wake.
- **Wake + synthesis:** parallel L1 calls (asyncio.gather) each with only that station's
  compressed context; one synthesis call merges bit-states + wake outputs into the answer.
- **Instrumentation is a first-class output:** every hop records timing + station IDs into a
  `QueryTrace` object returned with the answer.
- **Baseline harness:** same question answered by (a) flat top-k vector RAG and (b) full-context
  stuffing, with timing/token counts, so the speed claim is measured, not asserted.
- Exit criteria: cross-domain question → correct answer + trace, ≥2 domains flashed, wall-clock
  and token cost reported vs. baseline.

### M4 — Watch it think (live visualization)
- Stream `QueryTrace` events over a WebSocket as the flash executes.
- Animate: entry void pulses → linked voids light in hop order → contributing stations glow →
  synthesis path traces back. Click any lit node to see exactly what it contributed.
- Trace inspector panel: per-hop latency, stations consulted, tokens spent.
- Exit criteria: the demo script above runs end-to-end.

## Non-Goals for the MVP
Mobile apps; multi-user/sync; distributed tori; federated learning; thousands of *live* LLM
agents (the tiered model simulates scale honestly); L2 deep-dive escalation; GPU acceleration;
integrations (Notion/Obsidian) beyond plain markdown/JSON import.

## Open Questions (decide during M2/M3)
- Torus sizing: fixed 12×8 grid vs. growing divisions as a domain fills up.
- When bit-states go stale: re-compression cadence after many writes to one station.
- Router quality: pure embedding routing vs. LLM router — measure both in the M3 harness.
- Whether `ContextLoop` earns its place in the query path or remains an ingestion-time structure.
