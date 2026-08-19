// ContextTorus MCP server — mount the mind as memory in any MCP client.
//
// Speaks MCP over stdio (Claude Code, Claude Desktop) and optionally serves
// the same HTTP routes the web UI's backend mode expects (--http <port>), so
// the 3D visualization can watch the mind that MCP clients are writing to.
//
// One write path: this server imports the exact engine modules the UI uses —
// flashQuery, the MindTools executor, the ingestion chunker. The mind lives
// in a JSON file (default ~/.contexttorus/mind.json) in the same format as
// the UI's Export, so minds move freely between the file and the browser.
//
// Run:            npx tsx server.ts
// With UI bridge: npx tsx server.ts --http 8000
// Custom store:   npx tsx server.ts --mind D:\minds\alex.json

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { Network } from '../frontend/src/engine/types';
import { openStore } from './storage';
import { flashQuery } from '../frontend/src/engine/flashQuery';
import { executeMindTool, describeNetworkForAgent, rebuildVoidLinks, MEMORY_STYLE_RULES } from '../frontend/src/engine/mindTools';
import { makeEmptyTorus, relayoutConstellation, DOMAIN_COLORS, buildDemoNetwork } from '../frontend/src/demo/demoNetwork';
import { chunkText, ingestChunks, formatAge } from '../frontend/src/engine/ingest';

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
function argValue(flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}
const MIND_PATH = argValue('--mind') ?? path.join(os.homedir(), '.contexttorus', 'mind.db');
const HTTP_PORT = argValue('--http') ? Number(argValue('--http')) : null;
const SEED_DEMO = args.includes('--seed-demo');
const DAEMON = args.includes('--daemon');
const DREAM_NOW = args.includes('--dream-now');
const DREAM_INTERVAL_H = Number(argValue('--dream-interval') ?? 24);

// ---------------------------------------------------------------------------
// Mind store — SQLite (mind.db) by default, JSON when --mind ends in .json.
// See storage.ts; a pre-existing mind.json auto-migrates on first run.
// ---------------------------------------------------------------------------

let mind: Network;

function freshPersonalMind(): Network {
  // An empty personal mind: standard life domains, ring-linked plus a few
  // natural cross-links, ready to receive knowledge.
  const domains: Array<[string, string[]]> = [
    ['personal', ['creative', 'planning']],
    ['technical', ['work', 'learning']],
    ['work', ['technical', 'planning']],
    ['learning', ['technical', 'personal']],
    ['planning', ['work', 'personal']],
    ['creative', ['personal', 'learning']],
  ];
  const tori = relayoutConstellation(
    domains.map(([name, links]) =>
      makeEmptyTorus(name, links, DOMAIN_COLORS[name] ?? '#6b7280'))
  );
  return {
    network_id: 'personal_mind',
    user_id: os.userInfo().username,
    tori,
    voidLinks: rebuildVoidLinks(tori),
    stats: { total_tori: tori.length, total_tokens: 0, total_stations: 0 },
  };
}

const store = openStore(MIND_PATH, () => (SEED_DEMO ? buildDemoNetwork() : freshPersonalMind()));

function loadMindFile(): void {
  if (!mind || store.isStale()) mind = store.load();
}

/** Reload if another process wrote since our last load, run the mutation, persist. */
function withMind<T>(fn: (network: Network) => { result: T; updated?: Network }): T {
  loadMindFile();
  const { result, updated } = fn(mind);
  if (updated) {
    mind = updated;
    store.save(mind);
  }
  return result;
}

function touchContributions(network: Network, stationIds: Set<string>): Network {
  if (stationIds.size === 0) return network;
  const now = Date.now();
  return {
    ...network,
    tori: network.tori.map(t =>
      t.nodes.some(n => stationIds.has(n.id))
        ? {
            ...t,
            nodes: t.nodes.map(n =>
              stationIds.has(n.id)
                ? { ...n, lastAccessedAt: now, accessCount: (n.accessCount ?? 0) + 1 }
                : n
            ),
          }
        : t
    ),
  };
}

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });

// ---------------------------------------------------------------------------
// MCP tools — the MindTools contract, plus read surfaces
// ---------------------------------------------------------------------------

const server = new McpServer({ name: 'contexttorus', version: '0.1.0' });

server.tool(
  'flash_query',
  'Query the user\'s ContextTorus mind — a toroidal knowledge network. Routes through the best-matching domains and returns the stored memories (bit-states) most relevant to the query, each with its spatial address. Call this whenever the user\'s personal knowledge, past decisions, preferences, or project context would improve your answer.',
  { query: z.string().describe('Natural-language question to route through the mind') },
  async ({ query }) => text(withMind(network => {
    const trace = flashQuery(network, query);
    const hitIds = new Set(trace.contributions.map(c => c.stationId));
    const updated = touchContributions(network, hitIds);
    if (trace.contributions.length === 0) {
      return { result: `No memories matched. ${describeNetworkForAgent(network)}`, updated };
    }
    const lines = trace.contributions.map(c =>
      `[${c.domain} ${c.ring}.${c.tube} | score ${c.score.toFixed(2)}] ${c.excerpt}`);
    return {
      result: `Flashed ${trace.toriFlashed} domains, ${trace.stationsConsulted} memories answered (${trace.computeMs.toFixed(1)}ms):\n${lines.join('\n')}`,
      updated,
    };
  }))
);

server.tool(
  'store_bitstate',
  `Store a new memory in the user's mind. Call this when the conversation produced knowledge worth keeping: a decision, a fact about the user or their projects, a lesson learned, a preference. Check flash_query first to avoid storing duplicates. ${MEMORY_STYLE_RULES}`,
  {
    domain: z.string().describe('Existing domain to store into (create_domain first if none fits)'),
    content: z.string().describe('The memory, one dense sentence'),
    topics: z.array(z.string()).describe('2-4 lowercase topic tags for routing'),
    importance: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  },
  async (input) => text(withMind(network => {
    const outcome = executeMindTool(network, 'store_bitstate', input);
    return { result: outcome.result, updated: outcome.network };
  }))
);

server.tool(
  'create_domain',
  'Create a new domain torus in the user\'s mind, for knowledge that genuinely fits no existing domain. Short lowercase name; always link to at least one related existing domain.',
  {
    name: z.string().describe('Short lowercase domain name'),
    linked_domains: z.array(z.string()).describe('Existing domains to void-link to'),
  },
  async (input) => text(withMind(network => {
    const outcome = executeMindTool(network, 'create_domain', input);
    return { result: outcome.result, updated: outcome.network };
  }))
);

server.tool(
  'link_domains',
  'Create a void link between two existing domains that share topics but are not yet connected, so flash queries can hop between them.',
  { domain_a: z.string(), domain_b: z.string() },
  async (input) => text(withMind(network => {
    const outcome = executeMindTool(network, 'link_domains', input);
    return { result: outcome.result, updated: outcome.network };
  }))
);

server.tool(
  'update_bitstate',
  `Rewrite an existing memory in place — content, topics, and/or importance. Use when knowledge changed or a memory is stale, instead of storing a contradicting duplicate. Address by domain + ring + tube (shown in flash results and browse_domain). ${MEMORY_STYLE_RULES}`,
  {
    domain: z.string(),
    ring: z.number(),
    tube: z.number(),
    content: z.string().optional(),
    topics: z.array(z.string()).optional(),
    importance: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  },
  async (input) => text(withMind(network => {
    const outcome = executeMindTool(network, 'update_bitstate', input);
    return { result: outcome.result, updated: outcome.network };
  }))
);

server.tool(
  'forget_bitstate',
  'Erase a memory — the station becomes empty and available again. Use for duplicates, ingestion junk, or plain-wrong knowledge; prefer update_bitstate for merely-outdated memories.',
  { domain: z.string(), ring: z.number(), tube: z.number() },
  async (input) => text(withMind(network => {
    const outcome = executeMindTool(network, 'forget_bitstate', input);
    return { result: outcome.result, updated: outcome.network };
  }))
);

server.tool(
  'browse_domain',
  'List every memory a domain holds, with addresses, ages, and provenance. Use to survey what the mind knows about an area.',
  { domain: z.string() },
  async ({ domain }) => text(withMind(network => {
    const torus = network.tori.find(t => t.domain === domain.toLowerCase().trim());
    if (!torus) {
      return { result: `No domain "${domain}". ${describeNetworkForAgent(network)}` };
    }
    const stations = torus.nodes.filter(n => n.hasContent);
    if (stations.length === 0) return { result: `Domain "${torus.domain}" is empty.` };
    const lines = stations.map(n =>
      `[${torus.domain} ${n.ring}.${n.tube} | ${n.importance} | ${formatAge(n.createdAt)} | ${n.source ?? 'seed'}] ${(n.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '')}`);
    return { result: `${torus.domain}: ${stations.length} memories\n${lines.join('\n')}` };
  }))
);

server.tool(
  'ingest_text',
  'Bulk-ingest notes or documents into the user\'s mind. Chunks markdown/plain text (headings become topic context) and stores each chunk as a memory in the given domain. Use for "remember these notes" or when the user shares a document worth keeping.',
  {
    domain: z.string().describe('Existing domain to ingest into'),
    title: z.string().describe('Short title for the material, used as a topic tag'),
    content: z.string().describe('The markdown or plain text to ingest'),
  },
  async ({ domain, title, content }) => text(withMind(network => {
    const chunks = chunkText(content, title);
    const result = ingestChunks(network, domain.toLowerCase().trim(), chunks);
    if (result.stored === 0 && result.skipped > 0) {
      return { result: `Nothing stored — domain "${domain}" not found or full. ${describeNetworkForAgent(network)}` };
    }
    return {
      result: `Ingested ${result.stored} memories into "${domain}"${result.skipped ? ` (${result.skipped} chunks skipped — domain full)` : ''}.`,
      updated: result.network,
    };
  }))
);

// ---------------------------------------------------------------------------
// Filesystem discovery — point an agent at your computer
// ---------------------------------------------------------------------------

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'target', 'venv', '.venv',
  '__pycache__', '.next', '.cache', 'coverage', 'bin', 'obj', 'vendor',
]);
const PRIORITY_NAMES = /^(claude|agents|memory|notes|readme|todo|roadmap|vision|architecture|decisions|lessons)\.md$/i;

interface FoundFile { path: string; sizeKb: number; priority: boolean; modified: string }

function scanMarkdown(root: string, maxDepth: number, maxFiles: number): FoundFile[] {
  const found: FoundFile[] = [];
  const walk = (dir: string, depth: number) => {
    if (found.length >= maxFiles || depth > maxDepth) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (found.length >= maxFiles) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name.toLowerCase()) && !entry.name.startsWith('.')) {
          walk(full, depth + 1);
        }
      } else if (/\.(md|markdown)$/i.test(entry.name)) {
        try {
          const stat = fs.statSync(full);
          if (stat.size < 100 || stat.size > 512 * 1024) continue;
          found.push({
            path: full,
            sizeKb: Math.round(stat.size / 1024),
            priority: PRIORITY_NAMES.test(entry.name),
            modified: stat.mtime.toISOString().slice(0, 10),
          });
        } catch { /* unreadable — skip */ }
      }
    }
  };
  walk(root, 0);
  // Priority files (CLAUDE.md, memory notes, READMEs) first, then by recency
  return found.sort((a, b) =>
    Number(b.priority) - Number(a.priority) || b.modified.localeCompare(a.modified));
}

server.tool(
  'scan_markdown',
  'Walk a directory tree on the user\'s computer and find markdown files worth ingesting into the mind — CLAUDE.md files, agent-written memory notes, READMEs, project docs. Skips node_modules/.git/build dirs. Returns paths with sizes so you can review and choose; follow up with ingest_file for the keepers. Use when the user wants the mind to learn what is on their machine.',
  {
    root: z.string().describe('Absolute directory path to scan, e.g. C:\\Users\\me\\source'),
    max_depth: z.number().optional().describe('Directory depth limit (default 5)'),
    max_files: z.number().optional().describe('Stop after this many files (default 100)'),
  },
  async ({ root, max_depth, max_files }) => {
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      return text(`Not a directory: ${root}`);
    }
    const files = scanMarkdown(root, max_depth ?? 5, max_files ?? 100);
    if (files.length === 0) return text(`No markdown files found under ${root}.`);
    const lines = files.map(f =>
      `${f.priority ? '★ ' : '  '}${f.path} (${f.sizeKb}KB, modified ${f.modified})`);
    return text(
      `Found ${files.length} markdown files under ${root} (★ = CLAUDE.md/memory/README-class):\n${lines.join('\n')}\n\n` +
      'Review this list, then call ingest_file for the ones worth remembering. ' +
      'Prefer ★ files; skip generated changelogs and boilerplate.'
    );
  }
);

server.tool(
  'ingest_file',
  'Read a file from the user\'s disk and ingest it into the mind. Chunks markdown (headings become topic context) and stores each chunk as a memory with import provenance. Use after scan_markdown, or whenever the user points at a specific file.',
  {
    file_path: z.string().describe('Absolute path to a text/markdown file'),
    domain: z.string().describe('Existing domain to store into (usually "technical" for dev docs)'),
  },
  async ({ file_path, domain }) => text(withMind(network => {
    let content: string;
    try {
      const stat = fs.statSync(file_path);
      if (stat.size > 512 * 1024) return { result: `File too large (${Math.round(stat.size / 1024)}KB > 512KB): ${file_path}` };
      content = fs.readFileSync(file_path, 'utf-8');
    } catch (e: any) {
      return { result: `Cannot read ${file_path}: ${e?.message ?? e}` };
    }
    const chunks = chunkText(content, path.basename(file_path));
    const result = ingestChunks(network, domain.toLowerCase().trim(), chunks);
    if (result.stored === 0) {
      return { result: `Nothing stored — domain "${domain}" not found or full. ${describeNetworkForAgent(network)}` };
    }
    return {
      result: `Ingested ${result.stored} memories from ${path.basename(file_path)} into "${domain}"${result.skipped ? ` (${result.skipped} chunks skipped — domain full)` : ''}.`,
      updated: result.network,
    };
  }))
);

server.tool(
  'describe_mind',
  'Get an overview of the mind: every domain, how many memories each holds, and how they are linked. Use to orient before storing or creating domains.',
  {},
  async () => text(withMind(network => ({ result: describeNetworkForAgent(network) }))),
);

// ---------------------------------------------------------------------------
// Optional HTTP bridge — lets the web UI watch this mind live
// ---------------------------------------------------------------------------

function startHttpBridge(port: number): void {
  const respond = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end(JSON.stringify(body));
  };

  const httpServer = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') return respond(res, 204, {});
    const url = req.url ?? '';

    if (req.method === 'GET' && url.startsWith('/api/visualization/network')) {
      loadMindFile();
      return respond(res, 200, mind);
    }

    if (req.method === 'POST') {
      let raw = '';
      req.on('data', chunk => { raw += chunk; });
      req.on('end', () => {
        let body: any = {};
        try { body = JSON.parse(raw || '{}'); } catch { return respond(res, 400, { error: 'invalid JSON' }); }

        if (url.startsWith('/api/context/store')) {
          const result = withMind(network => {
            const outcome = executeMindTool(network, 'store_bitstate', {
              domain: body.domain, content: body.content, topics: body.topics, importance: body.importance,
            });
            return { result: outcome, updated: outcome.network };
          });
          return respond(res, result.isError ? 400 : 200, { message: result.result });
        }

        if (url.startsWith('/api/context/search')) {
          const results = withMind(network => {
            const trace = flashQuery(network, String(body.query ?? ''));
            return {
              result: trace.contributions.map(c => ({
                node_id: c.stationId,
                content: c.excerpt,
                topics: [],
                importance: 'MEDIUM',
                score: Math.min(c.score / 2.5, 1),
              })),
            };
          });
          return respond(res, 200, { results });
        }

        return respond(res, 404, { error: 'unknown route' });
      });
      return;
    }

    respond(res, 404, { error: 'unknown route' });
  });

  httpServer.listen(port, () => {
    console.error(`[contexttorus] HTTP bridge on http://localhost:${port} — the web UI will show this mind`);
  });
}

// ---------------------------------------------------------------------------
// Daemon — the always-on mind
//
// With --daemon, the server periodically dreams (consolidation over the
// shared store) and reports back through a written digest plus a desktop
// notification — the mind reaches you even when the app is closed.
// API key resolution: ANTHROPIC_API_KEY env var, or ~/.contexttorus/config.json
// { "apiKey": "sk-ant-…", "model": "claude-opus-5" }.
// ---------------------------------------------------------------------------

const CONFIG_PATH = path.join(os.homedir(), '.contexttorus', 'config.json');

interface AgentConfig {
  apiKey?: string;
  model?: string;
  telegramToken?: string;
  telegramChatId?: number;
}

function loadAgentConfig(): AgentConfig {
  const config: AgentConfig = {};
  try {
    const file = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    if (file.apiKey) config.apiKey = String(file.apiKey);
    if (file.model) config.model = String(file.model);
    if (file.telegramToken) config.telegramToken = String(file.telegramToken);
    if (file.telegramChatId) config.telegramChatId = Number(file.telegramChatId);
  } catch { /* no config file */ }
  if (process.env.ANTHROPIC_API_KEY) config.apiKey = process.env.ANTHROPIC_API_KEY;
  if (process.env.CONTEXTTORUS_MODEL) config.model = process.env.CONTEXTTORUS_MODEL;
  if (process.env.CONTEXTTORUS_TELEGRAM_TOKEN) config.telegramToken = process.env.CONTEXTTORUS_TELEGRAM_TOKEN;
  return config;
}

function saveConfigPatch(patch: Partial<AgentConfig>): void {
  let existing: Record<string, unknown> = {};
  try { existing = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); } catch { /* fresh */ }
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...existing, ...patch }, null, 2));
}

const DIGEST_PATH = path.join(os.homedir(), '.contexttorus', 'digest.md');

async function notifyDesktop(title: string, message: string): Promise<void> {
  try {
    const notifier = (await import('node-notifier')).default;
    notifier.notify({ title, message });
  } catch (e: any) {
    console.error(`[contexttorus] notification failed: ${e?.message ?? e}`);
  }
}

let dreaming = false;
async function runDreamJob(): Promise<void> {
  if (dreaming) return;
  const { apiKey, model } = loadAgentConfig();
  if (!apiKey) {
    console.error('[contexttorus] dream skipped: no API key. Set ANTHROPIC_API_KEY or ~/.contexttorus/config.json {"apiKey": "sk-ant-…"}');
    return;
  }
  dreaming = true;
  const startedAt = new Date();
  const log: string[] = [];
  console.error(`[contexttorus] dream starting (${model ?? 'claude-opus-5'})…`);
  try {
    const { runConsolidation } = await import('../frontend/src/engine/consolidate');
    loadMindFile();
    const report = await runConsolidation(mind, {
      onDomain: (domain) => { console.error(`[dream] ⟡ ${domain}`); },
      onLog: (line) => { log.push(line); console.error(`[dream] ${line}`); },
      onNetwork: (updated) => { mind = updated; store.save(mind); },
    }, { apiKey, model: model ?? 'claude-opus-5' });

    const summary = `${report.domainsReviewed} domains reviewed, ${report.actionsApplied} actions applied${report.errors ? `, ${report.errors} errors` : ''}`;
    const digest = [
      `## Dream — ${startedAt.toISOString().slice(0, 16).replace('T', ' ')}`,
      '',
      ...log.map(l => `- ${l}`),
      `- **${summary}**`,
      '',
    ].join('\n');
    fs.mkdirSync(path.dirname(DIGEST_PATH), { recursive: true });
    fs.appendFileSync(DIGEST_PATH, digest + '\n');
    console.error(`[contexttorus] dream done: ${summary} → digest at ${DIGEST_PATH}`);
    await notifyDesktop('ContextTorus — the mind dreamed', `${summary}. Digest: ~/.contexttorus/digest.md`);
    if (telegramBridge) {
      const highlights = log.filter(l => !l.startsWith('⟡')).slice(0, 8).map(l => `• ${l.trim()}`).join('\n');
      await telegramBridge.sendToOwner(`🌙 The mind dreamed: ${summary}${highlights ? `\n${highlights}` : ''}`);
    }
  } catch (e: any) {
    console.error(`[contexttorus] dream failed: ${e?.message ?? e}`);
  } finally {
    dreaming = false;
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

loadMindFile();
console.error(`[contexttorus] mind: ${MIND_PATH} (${mind.stats.total_stations} memories, ${mind.tori.length} domains)`);
if (HTTP_PORT) startHttpBridge(HTTP_PORT);

// Telegram bridge — only in long-running service modes (daemon / http), so
// short-lived stdio instances spawned by MCP clients never compete for the
// bot's single long-poll connection.
let telegramBridge: { sendToOwner: (text: string) => Promise<void> } | null = null;
if ((DAEMON || HTTP_PORT) && loadAgentConfig().telegramToken) {
  const cfg = loadAgentConfig();
  const { startTelegramBridge } = await import('./telegram');
  telegramBridge = startTelegramBridge({
    token: cfg.telegramToken!,
    boundChatId: cfg.telegramChatId,
    saveChatId: (chatId) => saveConfigPatch({ telegramChatId: chatId }),
    readMind: () => { loadMindFile(); return mind; },
    applyMind: (network) => { mind = network; store.save(mind); },
    agent: { apiKey: cfg.apiKey, model: cfg.model ?? 'claude-opus-5' },
    triggerDream: runDreamJob,
    log: (line) => console.error(`[contexttorus] ${line}`),
  });
}

if (DREAM_NOW) {
  await runDreamJob();
  if (!DAEMON && !HTTP_PORT) process.exit(0);
}
if (DAEMON) {
  const ms = Math.max(0.1, DREAM_INTERVAL_H) * 3_600_000;
  setInterval(() => { void runDreamJob(); }, ms);
  console.error(`[contexttorus] daemon: dreaming every ${DREAM_INTERVAL_H}h (next ~${new Date(Date.now() + ms).toLocaleTimeString()})`);
}

await server.connect(new StdioServerTransport());
console.error('[contexttorus] MCP server connected on stdio');
