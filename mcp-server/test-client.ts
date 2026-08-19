// Smoke test: spawn the MCP server over stdio and exercise the MindTools
// contract end-to-end against a throwaway mind file.
//
//   npx tsx test-client.ts

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const mindPath = path.join(os.tmpdir(), `contexttorus-test-${Date.now()}.db`);

const transport = new StdioClientTransport({
  command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
  args: ['tsx', path.join(import.meta.dirname, 'server.ts'), '--mind', mindPath],
});

const client = new Client({ name: 'smoke-test', version: '0.0.1' });
await client.connect(transport);

const tools = await client.listTools();
console.log('tools:', tools.tools.map(t => t.name).join(', '));

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  const first = (res.content as Array<{ type: string; text?: string }>)[0];
  const line = (first?.text ?? '').split('\n')[0];
  console.log(`${name}: ${line.slice(0, 110)}`);
  return first?.text ?? '';
}

await call('describe_mind');
await call('create_domain', { name: 'homelab', linked_domains: ['technical'] });
await call('store_bitstate', {
  domain: 'homelab',
  content: 'Three-node k3s cluster on thinkpads; longhorn at 2 replicas after the 3-replica rebuild saturated the switch',
  topics: ['k3s', 'longhorn', 'homelab'],
  importance: 'HIGH',
});
await call('ingest_text', {
  domain: 'technical',
  title: 'vim-notes',
  content: '# Vim\n\nMacros: record with q<reg>, replay with @<reg>. The dot command repeats the last change and composes beautifully with counts.',
});
const flash = await call('flash_query', { query: 'what did I decide about longhorn replicas?' });
await call('browse_domain', { domain: 'homelab' });

// Prune tools: rewrite, then forget
await call('update_bitstate', { domain: 'homelab', ring: 0, tube: 0, content: 'k3s cluster rebuilt in Aug 2026: longhorn now at 2 replicas with nightly restic backups', importance: 'CRITICAL' });
await call('store_bitstate', { domain: 'homelab', content: 'Temporary junk memory for forget test', topics: ['junk'] });
await call('forget_bitstate', { domain: 'homelab', ring: 0, tube: 1 });

// Filesystem discovery: scan this repo, ingest one real file
const repoRoot = path.resolve(import.meta.dirname, '..');
const scan = await call('scan_markdown', { root: repoRoot, max_files: 20 });
console.log('  scan lines:', scan.split('\n').length - 2);
await call('ingest_file', { file_path: path.join(repoRoot, 'VISION.md'), domain: 'learning' });
const flash2 = await call('flash_query', { query: 'what is a zero point in the toroidal mind?' });
console.log(flash2.includes('zero point') || flash2.includes('Zero Point') ? 'PASS: ingested file is retrievable' : 'WARN: check ingest retrieval');

await client.close();

// Verify SQLite persistence directly
const db = new Database(mindPath, { readonly: true });
const stations = (db.prepare('SELECT COUNT(*) AS c FROM stations WHERE has_content = 1').get() as any).c;
const domains = (db.prepare('SELECT domain FROM domains ORDER BY domain').all() as any[]).map(d => d.domain).join(',');
const updated = (db.prepare(`SELECT importance FROM stations WHERE torus_id = 'torus_homelab' AND ring = 0 AND tube = 0`).get() as any)?.importance;
const forgotten = (db.prepare(`SELECT has_content FROM stations WHERE torus_id = 'torus_homelab' AND ring = 0 AND tube = 1`).get() as any)?.has_content;
db.close();
console.log(`sqlite persisted: ${stations} memories across [${domains}]`);
console.log(updated === 'CRITICAL' ? 'PASS: update_bitstate persisted' : `FAIL: update not persisted (${updated})`);
console.log(forgotten === 0 ? 'PASS: forget_bitstate persisted' : `FAIL: forget not persisted (${forgotten})`);
console.log(flash.includes('longhorn') ? 'PASS: flash retrieved the stored memory' : 'FAIL: memory not retrieved');
fs.unlinkSync(mindPath);
