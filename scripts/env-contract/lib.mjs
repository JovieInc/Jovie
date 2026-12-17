// @queue-drift-baseline {"baseline":"scripts/env-contract/pending-review.baseline.gen.json","semantic":"combine-safe"}
// api-budget: vercel-api 90/hr - one env-name listing per PR push and merge-group run (about 30/hr at peak), up to three attempts each
// Env contract: one declaration of which environments need each env key that
// the Vercel-deployed web app reads, plus the checks that hold code and the
// real stores to it.
//
// Names only. Nothing here reads, keeps or prints an env value: the store
// check keeps `key`, `target` and `gitBranch` from Vercel's listing and drops
// every other field before anything else sees it.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createApiClient } from '../../packages/api-client/client.ts';
import { providerSpec } from '../../packages/api-client/contract.ts';
import { hashCredential } from '../../packages/api-client/store.ts';

export const CONTRACT_PATH = 'scripts/env-contract/contract.json';
export const PENDING_BASELINE_PATH =
  'scripts/env-contract/pending-review.baseline.gen.json';
export const CONTRACT_SCHEMA = 'jovie.env-contract/v1';
export const PENDING_SCHEMA = 'jovie.env-contract-pending/v1';
export const ENVIRONMENTS = Object.freeze([
  'production',
  'preview',
  'development',
]);

const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]sx?)$/;
// Files that never run inside the deployed app: tests, fixtures, stories,
// build and CI scripts, and tool configs.
const NON_RUNTIME_PATH =
  /(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|fixtures|stories|scripts|\.storybook|node_modules|\.next)\/|\.(?:test|spec|stories)\.[cm]?[jt]sx?$|(?:^|\/)(?:vitest|playwright|eslint|jest|tailwind|postcss)\.config\.|\.d\.ts$/;
const SCHEMA_FILE = /^apps\/web\/lib\/env(?:-[a-z-]+)?\.ts$/;
const DIRECT_READ =
  /process\.env\.([A-Z][A-Z0-9_]*)\b|process\.env\[\s*['"`]([A-Z][A-Z0-9_]*)['"`]\s*\]/g;
const SCHEMA_KEY = /^\s{2}([A-Z][A-Z0-9_]*)\s*:/;

/** Workspace packages the web app depends on ship inside its Vercel build. */
export function webScanRoots(root) {
  const manifest = JSON.parse(
    readFileSync(path.join(root, 'apps/web/package.json'), 'utf8')
  );
  const workspaceNames = new Set(
    Object.entries({ ...manifest.dependencies })
      .filter(([, spec]) => String(spec).startsWith('workspace:'))
      .map(([name]) => name)
  );
  const roots = ['apps/web'];
  const packagesDir = path.join(root, 'packages');
  if (existsSync(packagesDir)) {
    for (const dir of listDirs(packagesDir)) {
      const pkgPath = path.join(packagesDir, dir, 'package.json');
      if (!existsSync(pkgPath)) continue;
      const name = JSON.parse(readFileSync(pkgPath, 'utf8')).name;
      if (workspaceNames.has(name)) roots.push(`packages/${dir}`);
    }
  }
  return roots.sort();
}

function listDirs(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort();
}

export function isRuntimeSource(file) {
  return SOURCE_EXTENSIONS.test(file) && !NON_RUNTIME_PATH.test(file);
}

/** Every env key name read by one source file, with the first line that reads it. */
export function keysInSource(file, text) {
  const found = new Map();
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    for (const match of line.matchAll(DIRECT_READ)) {
      const key = match[1] ?? match[2];
      // `process.env.PREFIX_${name}` builds the name at runtime; not a key.
      if (key.endsWith('_')) continue;
      if (!found.has(key)) found.set(key, index + 1);
    }
    if (SCHEMA_FILE.test(file)) {
      const schemaMatch = SCHEMA_KEY.exec(line);
      if (schemaMatch && !found.has(schemaMatch[1]))
        found.set(schemaMatch[1], index + 1);
    }
  });
  return found;
}

/** Map of key -> first `file:line` that reads it, across the web app's runtime code. */
export function scanReads(
  root,
  { listFiles = gitListFiles, readFile = defaultReadFile } = {}
) {
  const roots = webScanRoots(root);
  const reads = new Map();
  for (const file of listFiles(root, roots)) {
    if (!isRuntimeSource(file)) continue;
    for (const [key, line] of keysInSource(file, readFile(root, file))) {
      if (!reads.has(key)) reads.set(key, `${file}:${line}`);
    }
  }
  return reads;
}

function gitListFiles(root, roots) {
  return execFileSync('git', ['ls-files', '-z', '--', ...roots], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
}

function defaultReadFile(root, file) {
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    return '';
  }
}

export function loadJson(root, relativePath, fallback = null) {
  const full = path.join(root, relativePath);
  if (!existsSync(full)) return fallback;
  return JSON.parse(readFileSync(full, 'utf8'));
}

/** Structural problems in the contract itself. */
export function validateContract(contract) {
  const errors = [];
  if (!contract || contract.schema !== CONTRACT_SCHEMA) {
    return [`${CONTRACT_PATH} must declare schema ${CONTRACT_SCHEMA}`];
  }
  for (const key of contract.platform ?? []) {
    if (!KEY_PATTERN.test(key))
      errors.push(`platform key ${key} is not an env key name`);
  }
  for (const [key, entry] of Object.entries(contract.keys ?? {})) {
    if (!KEY_PATTERN.test(key)) errors.push(`${key} is not an env key name`);
    if ((contract.platform ?? []).includes(key))
      errors.push(`${key} is listed as both a key and a platform key`);
    const required = entry?.required;
    if (!Array.isArray(required)) {
      errors.push(
        `${key} needs a required list (the environments it must be set in)`
      );
      continue;
    }
    for (const environment of required) {
      if (!ENVIRONMENTS.includes(environment))
        errors.push(`${key} names unknown environment ${environment}`);
    }
    if (new Set(required).size !== required.length)
      errors.push(`${key} repeats an environment`);
    const optional =
      typeof entry.optional === 'string' ? entry.optional.trim() : '';
    if (required.length === 0 && optional.length < 10) {
      errors.push(
        `${key} has no required environments: list where it must be set, or give "optional" with the reason the app works without it`
      );
    }
  }
  return errors;
}

/**
 * Static check (no secrets): every key the web app reads is declared in the
 * contract. Keys read before the contract existed sit in the pending-review
 * baseline, which may only shrink.
 */
export function checkStatic({ contract, pendingBaseline, reads }) {
  const errors = validateContract(contract);
  const pending = new Set(pendingBaseline?.keys ?? []);
  const declared = new Set([
    ...Object.keys(contract?.keys ?? {}),
    ...(contract?.platform ?? []),
  ]);
  const undeclared = [...reads.entries()]
    .filter(([key]) => !declared.has(key) && !pending.has(key))
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [key, where] of undeclared) {
    errors.push(
      `${key} is read at ${where} but missing from ${CONTRACT_PATH}: add it with the environments that need it`
    );
  }
  for (const key of [...pending].sort()) {
    if (declared.has(key)) {
      errors.push(
        `${key} is now declared in the contract: remove it from ${PENDING_BASELINE_PATH} (run with --write)`
      );
    }
  }
  const unreadPending = [...pending]
    .filter(key => !reads.has(key) && !declared.has(key))
    .sort();
  const unread = Object.keys(contract?.keys ?? {})
    .filter(key => !reads.has(key))
    .sort();
  return { errors, unreadPending, unread };
}

/** Keys the head contract requires somewhere the base contract did not. */
export function introducedRequirements(baseContract, headContract) {
  const introduced = new Map();
  for (const [key, entry] of Object.entries(headContract?.keys ?? {})) {
    const before = new Set(baseContract?.keys?.[key]?.required ?? []);
    const added = (entry.required ?? []).filter(
      environment => !before.has(environment)
    );
    if (added.length > 0) introduced.set(key, added);
  }
  return introduced;
}

/**
 * Reduce Vercel's env listing to key -> set of environments where it is set
 * for the whole environment (not only one git branch). Values never leave here.
 */
export function presenceFromVercel(envs) {
  const presence = new Map();
  for (const item of envs ?? []) {
    const key = typeof item?.key === 'string' ? item.key : null;
    if (!key || item.gitBranch) continue;
    const targets = Array.isArray(item.target) ? item.target : [item.target];
    const set = presence.get(key) ?? new Set();
    for (const target of targets)
      if (ENVIRONMENTS.includes(target)) set.add(target);
    presence.set(key, set);
  }
  return presence;
}

/** Every (key, environment) the contract requires that the store does not have. */
export function storeGaps(contract, presence) {
  const gaps = [];
  for (const [key, entry] of Object.entries(contract?.keys ?? {})) {
    for (const environment of entry.required ?? []) {
      if (!presence.get(key)?.has(environment)) gaps.push({ key, environment });
    }
  }
  return gaps.sort(
    (a, b) =>
      a.key.localeCompare(b.key) || a.environment.localeCompare(b.environment)
  );
}

/**
 * The merge rule: a PR fails when a requirement it introduces is not met in
 * the store. Gaps on requirements that predate the PR are reported, not
 * blocking; the paydown job owns them.
 */
export function evaluateStore({ baseContract, headContract, presence }) {
  const introduced = introducedRequirements(baseContract, headContract);
  const gaps = storeGaps(headContract, presence);
  const blocking = gaps.filter(({ key, environment }) =>
    introduced.get(key)?.includes(environment)
  );
  const existing = gaps.filter(
    ({ key, environment }) => !introduced.get(key)?.includes(environment)
  );
  return { introduced, blocking, existing };
}

/**
 * Fetch Vercel's env listing for one project through the shared api-client
 * (budget, retries, breaker), keeping names and targets only.
 */
export async function fetchVercelPresence({
  token,
  projectId,
  teamId,
  fetchImpl = fetch,
  retries = 3,
}) {
  const query = new URLSearchParams({ limit: '1000' });
  if (teamId) query.set('teamId', teamId);
  const url = `https://${providerSpec('vercel').hosts[0]}/v10/projects/${encodeURIComponent(projectId)}/env?${query}`;
  try {
    const client = createApiClient({
      provider: 'vercel',
      credential: hashCredential('vercel', token),
      fetch: fetchImpl,
    });
    const response = await client.request({
      url,
      headers: { authorization: `Bearer ${token}` },
      priority: 'merge',
      maxAttempts: retries,
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300)
      return { ok: false, reason: `HTTP ${response.status}` };
    const body = /** @type {{ envs?: Array<Record<string, unknown>> }} */ (
      response.json()
    );
    const slim = (body?.envs ?? []).map(item => ({
      key: item?.key,
      target: item?.target,
      gitBranch: item?.gitBranch ?? null,
    }));
    return { ok: true, presence: presenceFromVercel(slim), count: slim.length };
  } catch (error) {
    const status = /** @type {{ status?: number | null }} */ (error)?.status;
    return { ok: false, reason: status ? `HTTP ${status}` : 'request failed' };
  }
}

/** Read a file from a git revision, or null when it does not exist there. */
export function readAtRevision(root, revision, relativePath) {
  if (!revision) return null;
  try {
    return execFileSync('git', ['show', `${revision}:${relativePath}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/** True when the revision names a commit in this clone. */
export function revisionExists(root, revision) {
  if (!revision) return false;
  try {
    execFileSync('git', ['cat-file', '-e', `${revision}^{commit}`], {
      cwd: root,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}
