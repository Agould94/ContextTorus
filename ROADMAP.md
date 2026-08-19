# ROADMAP.md — From Demo to Second Mind to Enterprise Machine

Supersedes the milestone list in `MVP.md` (M1–M4 there described the original demo, now built).
This is the plan for making ContextTorus a real, daily-usable personal mind and an
enterprise-scalable context machine. Phases are ordered by dependency, not calendar.

---

## Phase A — The Persistent Personal Mind ✅ (built 2026-08-10)

- **Database**: IndexedDB persistence (`src/engine/persistence.ts`) — every mutation autosaves
  (debounced); load order is backend → saved mind → demo seed. The Tauri build swaps this
  module for SQLite behind the same interface.
- **Custody**: Export/Load the entire mind as a JSON file; Reset restores the demo seed.
- **Time layer**: every memory carries `createdAt`, `lastAccessedAt`, `accessCount`, and
  `source` (seed / user / agent / import). Freshness = exp(−age/14d):
  feeds routing (mild recency boost — relevance still dominates), the visualization
  (fresh memories glow brighter), and the browsing surfaces (age + recall count + provenance).
- **Ingestion v1**: markdown/text import (`src/engine/ingest.ts`) — heading-aware chunking,
  topics from filename + headings, lands as `source: 'import'` bit-states.
- **Agentic creation**: BYO-key in-browser agent with the MindTools contract
  (`flash_query`, `store_bitstate`, `create_domain`, `link_domains`).
- **Perusal**: DomainBrowser + camera fly-to; provenance and age visible everywhere.

## Phase B — The MCP Server ✅ (built 2026-08-10)

The mind mounts as memory in any MCP client (`mcp-server/` — see its README for
registration). Nine tools over stdio, importing the same engine modules as the UI:
the MindTools contract (`flash_query`, `store_bitstate`, `create_domain`,
`link_domains`) plus `browse_domain`, `ingest_text`, `describe_mind`, and the
**filesystem discovery pair** — `scan_markdown` (walks a directory tree for
CLAUDE.md / agent-memory / README-class files, skipping node_modules/.git) and
`ingest_file`. "Point Claude Code at your computer" works today: scan → review →
ingest. Mind persists to `~/.contexttorus/mind.json` (UI Export format — minds move
freely between file and browser). Optional `--http` bridge serves the web UI's
backend routes so the 3D view watches the MCP-written mind live. Smoke test:
`npx tsx test-client.ts` (all tools + persistence + retrieval verified).

**Interview engine also landed** (`frontend/src/engine/interview.ts` + InterviewPanel):
preset "quizzes for your life" packs (keyless), agent **gap analysis** ("what's missing
about this person that the mind cannot derive?" → personalized questions), voice input
via browser speech recognition, and end-of-session **synthesis** — 3-5 CRITICAL identity
statements stored in `personal`. The continuous-quiz loop (recurring gap audits that get
smarter as the mind grows) is the Phase C consolidation agent's second job.

**SQLite landed (2026-08-11):** `mcp-server/storage.ts` — better-sqlite3, WAL mode +
rev-counter staleness detection (safe across concurrent server instances), default store
`~/.contexttorus/mind.db`, auto-migrates a pre-existing `mind.json`, `--mind *.json` keeps
legacy JSON mode. The desktop app now talks to the bridge directly (`http://localhost:8000`
when in Tauri) and refetches on window focus — app + Claude Code + browser share one live
mind whenever the bridge runs. **Prune tools landed:** `update_bitstate` / `forget_bitstate`
in the shared executor, exposed over MCP and to the browser agent; per-memory forget (✕) in
the Domain Browser. **Memory contract:** `MEMORY_FORMAT.md` + `MEMORY_STYLE_RULES` injected
into every writing prompt. Remaining in B: FTS5 blended into routing.

## Phase C — Consolidation & Real Embeddings (the mind that sleeps)

- ✅ **Consolidation v1 — the Dream (2026-08-11):** `frontend/src/engine/consolidate.ts` +
  DreamPanel ("Dream · consolidate" in the sidebar, agent mode required). Domain by domain,
  memories ping through the zero points (stations pulse in the 3D view) while the agent
  merges near-duplicates, rewrites stale memories, reweights importance from recall counts,
  and forgets junk — every action logged with its reason. Conservative rules: distinct facts
  never merge; CRITICAL identity never dropped.
- ✅ **Interview v2 (2026-08-11):** one-tap multiple choice throughout; **Big Five (mini)**
  pack — 10 public-domain mini-IPIP items, Likert taps, scored into a trait profile stored
  as CRITICAL identity; **Type sketch** pack — 8 own-worded either/or taps → informal
  four-letter first pass. (True MBTI/Enneagram instruments are proprietary; the sketch is
  deliberately labeled informal.)
- ✅ **Torus growth (2026-08-11)** — domains never fill up: `growTorus` in the shared
  engine expands the ring grid (+6 rings) when a domain passes 85% or runs out of room,
  preserving every station's address and id. Wired into `store_bitstate` and
  `ingestChunks`, so every surface (UI, agent, MCP, daemon) benefits. Tested: 150-chunk
  overflow → 24 rings, zero drops, grid integrity verified. (This fixed a live bug: the
  user's `guardtrax` domain had hit the old 96-station cap and was silently dropping.)
- ✅ **IDF-weighted routing (2026-08-11)** — `computeIdf` in flashQuery: content matches
  weighted by term rarity across the whole mind, so distinctive terms dominate routing
  over ubiquitous ones. First step of the retrieval-quality ladder; ~8ms over ~275 memories.
- **Embeddings**: local model (fastembed/ONNX) + sqlite-vec; placement by semantic
  neighborhood so spatial locality is real. Routing upgrades from keyword scoring to
  hybrid (vector + FTS5 + topic + importance + recency). The remaining big retrieval lever.
- **Scheduled dreams**: run consolidation automatically (post-ingest, nightly in Tauri) and
  re-compress by age — compression levels map to consolidation (recent = MINIMAL … ancient
  = EXTREME).
- **Temporal geometry**: use the tube direction for age — fresh memories on the outer
  surface, consolidating inward. Gives the torus's second dimension a real job.

## Phase D — Ingestion Routes (the mind that knows you)

Ordered by value-per-effort:
1. **Conversation exports** — Claude and ChatGPT export JSON → sessions become memory.
   Highest signal-to-effort; the data is already about you.
2. **Note vaults** — point at an Obsidian/markdown folder; v1 chunker already handles the
   format. Tauri adds folder-watch for continuous sync.
3. **"Understand my computer"** — Tauri filesystem indexer: walk chosen directories, store
   per-file/per-project summaries as bit-states in a `filesystem` domain ("what is this
   folder, why does it exist, what's in it"). Agent-assisted summarization on ingest.
4. **Clipboard/quick-capture** — global hotkey → thought lands in the mind (desktop).
5. **Browser history/bookmarks** — optional, high-signal for "what was that thing I read."
6. **Email/calendar** — enterprise-adjacent; do it with connectors in Phase F.

Every route funnels through one pipeline: chunk → compress → embed → place → link,
with `source` provenance preserved.

### D+ (i) — The always-on mind ⏳ daemon v1 shipped 2026-08-11

`--daemon` mode on the MCP server: scheduled dreams over the shared SQLite mind, each run
appended to `~/.contexttorus/digest.md` and announced via **desktop notification** — the
mind reaches you with the app closed. Key from `ANTHROPIC_API_KEY` or
`~/.contexttorus/config.json`. Next for the daemon, in order:
1. **Ingestion jobs** — periodic email/calendar pulls (needs Phase D connectors) landing as
   memories before each dream consolidates them.
2. **Acting jobs** — scheduled "assistant passes" (drafts, reminders, prep-for-tomorrow
   digests) with an approval queue: proposed actions are memories the user confirms.
3. ✅ **Telegram bridge (2026-08-11)** — `mcp-server/telegram.ts`, zero deps (long-poll via
   fetch). Pairing-code binding (one owner chat, strangers ignored), inbound message →
   flash query → full agent turn when a key is configured (the phone conversation grows
   the mind; replies carry the knowledge trace + mind-growth log), `/mind`, `/dream`,
   dream digests delivered to chat. Slack/SMS later via the same shape.
4. Tauri manages the daemon (auto-start, tray status, digest viewer in-app).

The differentiator at every step: nothing is a black box — every daemon action is a logged,
addressable memory with provenance, and the digest is the mind explaining itself.

### D+ (ii) — The mind's hands (connectors & acting on your behalf)

The mind doesn't just remember — it reaches: **email, calendar, and inbox connectors**
that both *ingest* (meetings, threads, commitments become memories) and *act* (the agent
drafts, schedules, reminds — with approval gates). Architecture: the desktop app's agent
consumes **existing MCP servers** (Gmail, Calendar, etc.) the same way Claude Code consumes
ours — we don't rebuild integrations, we mount them, and the toroidal mind is the shared
memory between all of them. Onboarding funnel: the first-run wizard becomes *link your
accounts → pick folders → interview → watch the mind assemble*, one clean UI, no terminal
ever. **Key/monetization model:** BYO Anthropic key is the free/self-serve tier (key stays
local); the paid tier proxies model calls through our endpoint with an account —
which is where multi-model support (Claude / others) also lands, behind one interface.

## Phase E — Desktop (Tauri) + Backend Convergence  ⏳ shell scaffolded 2026-08-10

- ✅ Rust toolchain + Tauri v2 scaffold (`frontend/src-tauri/`): native window (1440×900),
  identifier `com.contexttorus.app`, `npx tauri dev` for live dev, `npx tauri build` for
  the installer. v1 desktop = the full 3D UI in a native window with webview persistence.
- Next: SQLite + sqlite-vec replace IndexedDB (shared `~/.contexttorus/mind.db`, WAL mode,
  same file the MCP server opens); bundle the MCP server as a sidecar/daemon; tray icon;
  folder watchers; first-run wizard (folders → import → interview → synthesis).
- The mind becomes a file you own: `~/.contexttorus/mind.db`.

## Phase F — The Organization Mind (enterprise)

- **Topology = org chart of knowledge**: one torus per team/domain; void links as *gated*
  bridges; tori are natural permission boundaries (a user's flash query only propagates
  through voids they're allowed to cross).
- **Connectors**: Drive, Slack, Confluence, ticketing → per-source ingestion into the
  owning team's torus, provenance preserved.
- **Surfaces**: the 3D view as onboarding ("watch what the org knows and where"),
  knowledge-gap audit (empty/unlinked tori), and query traces as compliance evidence
  ("which memories produced this answer") — the AI-auditability story.
- **Multi-user**: server-side network store, per-user caller identities, write review
  queues (agent-proposed memories a human approves).

## Standing principles

- Local-first for the personal mind; the enterprise variant is a deliberate fork, not a drift.
- Every memory has an address, an age, and an author. No black-box writes.
- The MindTools contract is the one write path — UI, agent, MCP, and ingestion all go
  through it, so provenance and hygiene are enforced in one place.
