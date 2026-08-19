// Writes dist/version.json after every build so the portfolio site can show
// when the embedded demo was last deployed. Commit sha comes from the host's
// build env (Netlify: COMMIT_REF, Vercel: VERCEL_GIT_COMMIT_SHA) with a
// local-git fallback for dev builds.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

function resolveCommit() {
  const fromEnv = process.env.COMMIT_REF ?? process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim();
  } catch {
    return 'local';
  }
}

const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
fs.mkdirSync(distDir, { recursive: true });
const payload = { updated: new Date().toISOString(), commit: resolveCommit() };
fs.writeFileSync(path.join(distDir, 'version.json'), JSON.stringify(payload));
console.log(`version.json: ${JSON.stringify(payload)}`);
