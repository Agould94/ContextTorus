# ContextTorus MCP Server

Mounts your ContextTorus mind as memory in any MCP client — Claude Code, Claude
Desktop, or anything MCP-speaking. Imports the same engine modules as the web UI
(one write path), persists to `~/.contexttorus/mind.json` in the same format as
the UI's Export, so minds move freely between file and browser.

## Setup

```bash
cd mcp-server
npm install
```

### Register with Claude Code

```bash
claude mcp add contexttorus -- npx tsx C:\Users\agoul\source\repos\ContextTorus\mcp-server\server.ts
```

### Register with Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "contexttorus": {
      "command": "npx",
      "args": ["tsx", "C:\\Users\\agoul\\source\\repos\\ContextTorus\\mcp-server\\server.ts"]
    }
  }
}
```

## Tools

| Tool | What it does |
|---|---|
| `flash_query` | Route a question through the mind; returns matching memories with addresses (touches access recency) |
| `store_bitstate` | Store one new memory in a domain |
| `create_domain` | Grow a new domain torus, linked into the constellation |
| `link_domains` | Void-link two domains that share topics |
| `browse_domain` | List everything a domain holds, with ages and provenance |
| `ingest_text` | Bulk-ingest pasted notes/documents (heading-aware chunking) |
| `scan_markdown` | Walk a directory tree for CLAUDE.md / memory / README-class markdown worth remembering |
| `ingest_file` | Read a file from disk into the mind |
| `describe_mind` | Overview: domains, counts, links |

**"Learn my computer" flow:** ask Claude Code to `scan_markdown` your source root,
review the ★ candidates, and `ingest_file` the keepers.

## Options

| Flag | Effect |
|---|---|
| `--mind <path>` | Use a different mind store (default `~/.contexttorus/mind.db`, SQLite; a `.json` path uses legacy JSON storage; a pre-existing mind.json auto-migrates) |
| `--http <port>` | Also serve the web UI's backend routes, so the 3D visualization (browser dev/preview via proxy, and the desktop app directly) shows this mind live |
| `--seed-demo` | Initialize a new mind from the demo persona instead of empty domains |
| `--daemon` | Always-on mode: dream (consolidate) on a schedule, write a digest, send a desktop notification |
| `--dream-interval <h>` | Hours between dreams in daemon mode (default 24) |
| `--dream-now` | Run one dream immediately (exits after, unless combined with `--daemon`/`--http`) |

## Daemon mode — the always-on mind

```bash
npx tsx server.ts --daemon --http 8000
```

Every interval the mind **dreams**: consolidation sweeps every domain (merge, rewrite,
reweight, forget), then the run is reported two ways — appended to
`~/.contexttorus/digest.md` (a running journal of what the mind did while you were away)
and a **desktop notification**. The agent key comes from `ANTHROPIC_API_KEY` or
`~/.contexttorus/config.json`:

```json
{ "apiKey": "sk-ant-…", "model": "claude-opus-5" }
```

To start it with Windows: Task Scheduler → run `npx tsx <path>\server.ts --daemon --http 8000`
at logon. The Tauri app will eventually bundle and manage the daemon itself.

## Telegram — the mind in your pocket

Message your mind from anywhere; answers come back with their knowledge trace, and (with
an API key configured) the conversation **grows the mind** — the agent stores what it
learns, right from your phone. Dream digests arrive in the chat too.

1. In Telegram, talk to **@BotFather** → `/newbot` → pick a name → copy the token.
2. Add it to `~/.contexttorus/config.json`:
   ```json
   { "apiKey": "sk-ant-…", "telegramToken": "123456:ABC-…" }
   ```
3. Run the daemon (`--daemon` and/or `--http`; bare stdio instances never poll, so MCP
   sessions don't fight over the bot). The console prints a **6-digit pairing code**.
4. Message your bot the code. Paired — that chat is bound (and saved to config); every
   other chat is ignored forever.

Commands: any text = a query through your mind · `/mind` = overview · `/dream` =
consolidate now (digest arrives in chat).

## Smoke test

```bash
npx tsx test-client.ts
```

Spawns the server over stdio against a throwaway mind file and exercises every tool.
