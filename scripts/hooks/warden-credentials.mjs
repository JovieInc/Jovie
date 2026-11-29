// Token Pass credential for local Warden review; never logs a token's value.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { executable } from './warden-observation.mjs';

const repoRoot = join(import.meta.dirname, '..', '..');

// The Vercel project whose OIDC token AI Gateway bills to Token Pass. Ids are
// not secrets; they let the Vercel CLI pull without a `vercel link`.
export const VERCEL_TEAM_ID = 'team_bpNDbti6srVLYPKdmQLu4UgT';
export const VERCEL_PROJECT_ID = 'prj_HPZm5iGtARQ2qef6g2xtjgFIGDVY';
export const FALLBACK_MODEL = 'anthropic/claude-haiku-5-5';

// Warden reviews the repository it runs in; read its config and env file there.
export function workRoot() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  return top.status === 0 && top.stdout.trim() ? top.stdout.trim() : repoRoot;
}

function tokenLive(token, now = Date.now()) {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString('utf8')
    );
    return typeof payload.exp === 'number' && payload.exp * 1000 > now + 60_000;
  } catch {
    return false;
  }
}

function envFileValue(file, name) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(
      /^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/
    );
    if (!match || match[1] !== name) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
    return value || null;
  }
  return null;
}

function cacheFile(env) {
  return join(
    env.XDG_CACHE_HOME || join(homedir(), '.cache'),
    'jovie-warden/vercel-oidc-token'
  );
}

// Asks a signed-in Vercel CLI for a fresh development OIDC token. The pull
// lands in a private temp dir that is removed at once; only the token is kept,
// in a 0600 cache file, until it expires.
function refreshToken(env) {
  if (env.WARDEN_VERCEL_REFRESH === 'off') return null;
  const vercel = executable('vercel');
  if (!vercel) return null;
  const dir = mkdtempSync(join(tmpdir(), 'jovie-warden-oidc-'));
  try {
    const file = join(dir, 'pull.env');
    spawnSync(
      vercel,
      ['env', 'pull', file, '--yes', '--environment=development'],
      {
        env: {
          ...env,
          VERCEL_ORG_ID: VERCEL_TEAM_ID,
          VERCEL_PROJECT_ID,
        },
        stdio: 'ignore',
        timeout: 30_000,
      }
    );
    const token = envFileValue(file, 'VERCEL_OIDC_TOKEN');
    if (!token || !tokenLive(token)) return null;
    const cache = cacheFile(env);
    mkdirSync(join(cache, '..'), { recursive: true, mode: 0o700 });
    writeFileSync(cache, token, { mode: 0o600 });
    chmodSync(cache, 0o600);
    return token;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Finds or refreshes a Token Pass credential: { token, source } or { token: null, expired }. */
export function gatewayCredential(env, root = workRoot()) {
  if (env.WARDEN_AI_GATEWAY_API_KEY)
    return { token: env.WARDEN_AI_GATEWAY_API_KEY, source: 'gateway key' };
  let expired = false;
  const candidates = [
    [env.VERCEL_OIDC_TOKEN, 'Vercel OIDC token'],
    [
      envFileValue(
        env.WARDEN_VERCEL_ENV_FILE || join(root, 'apps/web/.env.local'),
        'VERCEL_OIDC_TOKEN'
      ),
      'Vercel OIDC token (.env.local)',
    ],
    [
      (() => {
        try {
          return readFileSync(cacheFile(env), 'utf8').trim() || null;
        } catch {
          return null;
        }
      })(),
      'Vercel OIDC token (cached)',
    ],
  ];
  for (const [token, source] of candidates) {
    if (!token) continue;
    if (tokenLive(token)) return { token, source };
    expired = true;
  }
  const fresh = refreshToken(env);
  if (fresh) return { token: fresh, source: 'Vercel OIDC token (refreshed)' };
  return { token: null, expired };
}

/** warden.toml with every pinned model swapped for the Haiku fallback. */
export function fallbackConfig(toml) {
  return toml.replace(/^(\s*model\s*=\s*)"[^"]*"/gm, `$1"${FALLBACK_MODEL}"`);
}
