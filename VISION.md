# VISION.md — The Toroidal Mind

> This document reframes ContextTorus from a *conversation-memory compression system* into what it
> actually is: **an orchestration substrate for massively parallel agents** — a graph purpose-built
> for agent minds, with the torus network as its routing fabric. The memory/compression layer
> remains, but as the *fuel* of the system, not the product.

---

## The Two Problems We Are Solving

1. **Time-to-correct-information.** Today an agent answering a hard question does a deep,
   sequential search: read, reason, call tools, read more. Latency compounds with every hop. The
   barrier to agents that "think in real time" is not intelligence — it is **snap-back latency**:
   how fast the right knowledge, on the right subject, comes back when asked.

2. **Visibility into what agent networks know.** Agent memory today is a black box — embeddings in
   a vector store, files in a folder, no human-legible map. Users cannot trace *what their minds
   know, or where that knowledge lives*. ContextTorus gives every piece of knowledge a **spatial
   address** (torus → ring → tube position) and every query a **visible propagation path**. You can
   literally watch the mind think.

---

## Vocabulary (canonical terms)

| Term | What it is | Maps to existing code |
|------|-----------|----------------------|
| **The Caller** (the Eye / the Mind) | The top-level orchestrator LLM. It does **not** live inside the network — it sees the whole network from outside and makes targeted calls into zero points. | *New component* (does not exist yet) |
| **Zero Point** | The void at the center of each torus. Holds no content; its only job is **routing** — it knows exactly which agents to launch for an incoming query, and links to every other zero point for O(1) cross-network jumps. | `VoidNode` (`backend/core/torus_node.py`) |
| **Agent Station** | A node on a torus surface. Not just compressed text — it is the *standing context* of a micro-agent specialized in one narrow knowledge slice. | `TorusNode` |
| **Bit-State** | The precomputed, answer-ready state an agent station holds: compressed context + topics + embedding. Querying a bit-state is a lookup, not an LLM call. | `TorusNode.compressed_context` + `embedding_id` |
| **Mind-State (ring)** | A ring of a torus: a coherent sub-specialty within a domain. The torus ring is "the mind state of a thousand agents," each with a very specific knowledge set. | Torus ring dimension (`ring_divisions`) |
| **Flash Query** | The core operation. One prompt enters one zero point → fans out across linked zero points → each launches its relevant agent stations in parallel → terse bit-state answers snap back → synthesis cascades to the Caller. "Call one, you're calling ten." | Skeleton exists: `TorusNetwork.cross_torus_search` / `semantic_search` with `max_void_jumps` |
| **The Zip Field** | The full mesh of void-to-void links — the shortest-path fabric between all knowledge in the system. | `VoidNode.linked_voids` + `TorusNetwork.domain_index` |

---

## The Flash Query Lifecycle

```
        THE CALLER (the Eye — outside the network)
              │  one targeted prompt
              ▼
        ┌───────────┐   zero-point links (the zip field)
        │ ZERO POINT│◄──────────────┬──────────────┐
        │ (router)  │               │              │
        └─────┬─────┘         ┌─────▼────┐   ┌─────▼────┐
              │ launches      │ZERO POINT│   │ZERO POINT│
              ▼ in parallel   └─────┬────┘   └─────┬────┘
     ┌────┬────┬────┐               ▼              ▼
     │ AS │ AS │ AS │          (their own agent stations,
     └──┬─┴──┬─┴──┬─┘           all in parallel)
        │    │    │
        ▼    ▼    ▼
      terse bit-state answers  ──►  SYNTHESIS  ──►  back to the Caller
```

1. The Caller issues a prompt into the best-matching zero point (or broadcasts to several).
2. The zero point's **router** decides: which of its own agent stations answer, and which linked
   zero points to flash (with a configurable fan-out limit and jump limit).
3. Each activated agent station returns a **brief, snap-back response** — the bit-state it already
   holds, not a fresh deep search.
4. Answers are synthesized on the way back up and delivered to the Caller as one coherent result,
   with a full trace of which stations contributed.

## Why This Is Actually Low-Latency (the tiered-agent trick)

"Thousands of agents in parallel" is not thousands of live LLM calls. The critical design move:

- **L0 — Bit-state lookup (no LLM call).** Most agent stations answer from their precomputed
  compressed context + embedding. This is a local disk/memory read — microseconds. Thousands of
  these are effectively free and perfectly parallel.
- **L1 — Agent wake (small, cheap LLM call).** When a bit-state isn't enough, the station "wakes":
  a small model runs with *only that station's tiny standing context*. Milliseconds-to-seconds,
  and many can run concurrently.
- **L2 — Deep dive (full agent).** Rare escalation for genuinely hard sub-questions.

So a flash query costs roughly: **1 router decision + N local lookups + k small wakes + 1
synthesis call** — approximately *two real LLM calls per query regardless of network size*. That
is the real-time claim, made concrete. The torus is what makes the N local lookups *correct*:
spatial locality (related knowledge is physically adjacent) and the zip field (any domain is one
jump away) mean the router can select a tiny, right subset instead of searching everything.

## Watching the Mind Think

The 3D view is not decoration — it is the **observability layer** and the second product pillar:

- A field of toroids floating in black space, linked by thousands of void-to-void threads.
- When a flash query runs, the propagation renders live: the entry zero point pulses, linked
  voids light in sequence, contributing agent stations glow, and the synthesis path traces back.
- Every answer ships with its **knowledge trace**: exactly which stations (spatial addresses)
  contributed, so users can audit, correct, or relocate what their mind knows.

## Local-First Principle

The end state is a **desktop/mobile application over locally stored solid-state memory**. The
entire network — every torus, bit-state, embedding, and link — lives on the user's disk. Retrieval
(L0) never touches the network. LLM calls happen only for routing, waking, synthesis, and
ingestion-time compression — and those can eventually move to local models too. Your mind is
yours, on your machine, inspectable.

## What Changes vs. the Original Framing

| Original (CLAUDE.md) | Now |
|---|---|
| Torus stores compressed conversation history | Torus organizes **agent stations**; compressed context is each station's standing state |
| Void = index + cross-domain hyperlink | Zero point = **active router agent** + hyperlink junction |
| LLM queries the network via tools | The **Caller** flash-queries the network; the network answers as a parallel swarm |
| Compression for storage efficiency | Compression to keep each station's context **small enough to wake instantly** |
| Visualization to explore stored data | Visualization to **watch queries propagate in real time** + trace knowledge |

Nothing in the core layer is thrown away — `VoidNode`, `TorusNode`, `ContextLoop`,
`TorusNetwork` all carry forward. The reframe changes what we *build on top of them* next.
See `MVP.md` for the concrete build plan.

---

## The Second Mind (added 2026-08-10)

The end state is not a memory feature — it is a **personal agent with a mind that lives with
the user**: it holds your knowledge, builds new knowledge, and stores its memories in a space
you can peruse and jump through visually. Two product stances share this one substrate:

- **An assistant with a mind** — the mind is context behind a conversational agent.
- **A second mind for you** — the mind itself is the product; you browse it, correct it,
  watch it grow; agents are its gardeners.

The substrate stays agnostic between them; the read/write policy and UX decide. What makes
this different from every "AI memory" product is **legibility**: every memory has a spatial
address you can visit, every change has a visible author, and you can watch retrieval happen.

**Three pillars, all now real in the demo:**
1. **Flash queries** — bounded parallel retrieval you can watch (`flashQuery.ts`).
2. **Agentic creation** — the agent builds its own mind through the MindTools contract
   (`mindTools.ts`): `flash_query`, `store_bitstate`, `create_domain`, `link_domains`.
   The same contract will back the Python service at M3, so agent capabilities are identical
   in demo and full deployments.
3. **Perusal** — the whole domain space is navigable: select a domain, the camera flies to
   its torus, and the DomainBrowser lists every bit-state it holds.

**Integration strategy:** expose the mind as an **MCP server**. Rather than competing with
assistants, ContextTorus becomes the memory layer any of them can mount — Claude, Claude
Code, desktop agents — all reading and writing one legible, local mind through the same
MindTools contract.

**Scaling the same topology up:** an **organization mind** — one torus per team/domain,
void links as gated bridges, connectors (Drive, Slack, Confluence) as ingestion sources.
Tori are natural permission boundaries; the visualization becomes an onboarding and
knowledge-audit surface ("watch what the org knows, and where"). Enterprise context is
expensive and scattered; this is the strongest commercial thesis for the architecture.
