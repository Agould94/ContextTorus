# MEMORY_FORMAT.md — How Memories Are Stored, Stated, and Kept Coherent

The mind's long-term value depends on every memory being maximally useful to an LLM that
retrieves it later, possibly years later, possibly with zero other context. These are the
rules; the enforceable core lives in code as `MEMORY_STYLE_RULES` (`mindTools.ts`) and is
injected into every prompt that writes memories — the browser agent, the MCP tools, the
interview synthesis, and the consolidation dream.

## The unit: one fact, self-contained

A bit-state is **one fact stated as one dense sentence that survives total decontextualization**.
The retrieval test: if this sentence appeared alone in a future model's context window, would
it be fully understood and correctly weighted?

- **Subject-first, never pronoun-first.** "Project GTStats3 uses EF6" — not "It uses EF6."
  Retrieved memories arrive shuffled; a pronoun's referent is gone.
- **Absolute time, never relative.** "In March 2026 the user decided…" — not "last month."
  Relative dates rot the moment they're stored. (The `createdAt` timestamp records when the
  memory formed; the *content* records when the fact was true.)
- **Facts carry their epistemic status.** "The user believes X", "As of 2026-08, X was
  planned" — an LLM must be able to distinguish settled fact, opinion, and intention.
- **No hedging filler.** "Probably", "it seems" without an owner is noise; either state the
  fact or state who thinks it.

## The metadata: routing, weighting, trust

Every memory carries structured fields the content never has to repeat:

| Field | Job | Rule |
|---|---|---|
| `topics` (2–4) | Routing — how flash queries find it | Lowercase, generic-to-specific mix; the words a future query would use |
| `importance` | Weighting — CRITICAL identity → LOW trivia | CRITICAL is reserved for identity/synthesis; agents never delete CRITICAL |
| `source` | Trust — seed / user / agent / import | User-stated beats agent-inferred beats imported; conflicts resolve toward higher trust |
| `createdAt` / `lastAccessedAt` / `accessCount` | Time layer — freshness in routing + glow, consolidation input | Written by the system, never by prompts |
| domain + ring.tube | The spatial address — citable, browsable, correctable | Assigned by placement, shown in every trace |

## The lifecycle: written once, tended forever

Coherence comes from the **write path being singular** (every writer goes through the
MindTools executor) and from **maintenance being a first-class operation**:

1. **Write** — `store_bitstate` (agents check `flash_query` first to avoid duplicates).
2. **Amend** — `update_bitstate` rewrites in place when knowledge changes. The rule agents
   follow: *prefer updating an outdated memory over storing a contradicting duplicate* —
   contradiction is the biggest threat to a coherent mind.
3. **Forget** — `forget_bitstate` erases junk, duplicates, and wrong knowledge; the station
   frees up. Users can forget from the Domain Browser; agents can't touch CRITICAL.
4. **Dream** — the consolidation run (`consolidate.ts`) sweeps every domain through its zero
   point: merge near-duplicates into denser statements, rewrite stale or badly-formatted
   memories, promote much-recalled knowledge, demote trivia, forget noise. Conservative by
   design: distinct facts never merge, identity never drops. The run is watchable — stations
   pulse as they're reviewed, and every action logs its reason.

## Stability principles

- **Additivity**: normal operation only adds or amends; bulk destruction requires the user
  (Reset) or explicit per-memory intent. There is no code path that silently drops memories.
- **Bounded contradiction window**: dreams run periodically, so contradictions can exist only
  between consolidation passes, and always lose to higher-trust sources.
- **Everything is auditable**: address + age + author + recall count are visible on every
  memory in the UI and in every MCP response — a memory that can be inspected can be trusted
  or corrected, never merely believed.
- **Compression deepens with age** (roadmap, Phase C): recent memories keep detail; old ones
  consolidate toward structured facts — the compression levels map to memory consolidation,
  keeping total context spend bounded as the mind grows for years.
