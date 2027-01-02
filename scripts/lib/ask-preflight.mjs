// Ask pre-flight loader (JovieInc/ci canon/PREFLIGHT.md, JOV-17526).
// Runs the company matcher at the JovieInc/ci SHA this repo pins in
// .github/workflows/company-guards.yml, so every agent here loads one version.
// JOVIE_CI_DIR points at a local ci checkout instead (receipt says so).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PIN_FILE = '.github/workflows/company-guards.yml';
const MANIFEST = 'canon/preflight/manifest.json';
const RAW = 'https://raw.githubusercontent.com/JovieInc/ci';

/** @typedef {(url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, text: () => Promise<string> }>} FetchText */
/** @typedef {{ env?: NodeJS.ProcessEnv, root?: string, fetchImpl?: FetchText }} SourceOptions */
/** @typedef {SourceOptions & { stdout?: (text: string) => void, stderr?: (text: string) => void }} RunOptions */

export function readCiPin(root = REPO_ROOT) {
  const text = readFileSync(join(root, PIN_FILE), 'utf8');
  const sha = text.match(/^# ci-ref: ([0-9a-f]{40})$/m)?.[1];
  if (!sha)
    throw new Error('ask-preflight: no "# ci-ref: <sha>" pin in ' + PIN_FILE);
  return sha;
}

export function cacheDir(sha, env = process.env) {
  const base = env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'jovie', 'ask-preflight', sha);
}

/** @param {FetchText} fetchImpl @param {string} sha @param {string} path */
async function fetchText(fetchImpl, sha, path) {
  const url = RAW + '/' + sha + '/' + path;
  const get = () => fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
  const res = await get().catch(get);
  if (res.status === 404 && path === MANIFEST)
    throw new Error(
      'ask-preflight: pinned JovieInc/ci ' +
        sha +
        ' has no ' +
        MANIFEST +
        ' yet; the next ci pin bump brings it (or set JOVIE_CI_DIR to a ci checkout)'
    );
  if (!res.ok)
    throw new Error(
      'ask-preflight: fetching ' +
        path +
        ' at JovieInc/ci ' +
        sha +
        ' failed: HTTP ' +
        res.status
    );
  return res.text();
}

/** @param {SourceOptions} [options] */
export async function resolveCiSource({
  env = process.env,
  root = REPO_ROOT,
  fetchImpl = fetch,
} = {}) {
  if (env.JOVIE_CI_DIR) {
    const dir = resolve(env.JOVIE_CI_DIR);
    if (!existsSync(join(dir, MANIFEST)))
      throw new Error(
        'ask-preflight: JOVIE_CI_DIR ' + dir + ' has no ' + MANIFEST
      );
    return { dir, ref: 'local:' + dir };
  }
  const sha = readCiPin(root);
  const dir = cacheDir(sha, env);
  const done = join(dir, '.complete');
  if (!existsSync(done)) {
    const manifestText = await fetchText(fetchImpl, sha, MANIFEST);
    const { files } = JSON.parse(manifestText);
    for (const path of files) {
      const text =
        path === MANIFEST
          ? manifestText
          : await fetchText(fetchImpl, sha, path);
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    writeFileSync(done, sha + '\n');
  }
  return { dir, ref: sha };
}

// Append local tools to the company routes without changing its verdict.
export function jovieRoutes(ask) {
  const routes = [];
  const webhook = /\bwebhooks?\b/i.test(ask);
  if (
    webhook ||
    /\b(idempotent|idempotency|state machines?|retry (logic|policies|policy|queues?|handlers?|backoff))\b/i.test(
      ask
    ) ||
    /\b(event|message|job|notification|queue|delivery) (delivery|deliveries|retries|retry|workers?|failures?)\b/i.test(
      ask
    )
  ) {
    const stripe = webhook && /\bstripe\b/i.test(ask);
    routes.push({
      id: 'jovie-stateful-tests',
      how:
        'Use .claude/rules/hermetic-ci.md. Reuse fixtures and control the clock and external I/O. Inject failures and vary event order with a fixed seed. Assert state and side effects, then replay any failing case.' +
        (stripe
          ? ' For billing, use apps/web/tests/unit/api/stripe/webhooks.test-utils.ts and run pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/api/stripe/webhooks.idempotency.test.ts.'
          : ''),
    });
  }
  if (
    /\b((creator|artist|profile|landing(?:[- ]page)?|homepage|hero|marketing|product) (copy|headlines?|bios?|taglines?)|release posts?|fan emails?)\b/i.test(
      ask
    ) ||
    /\b(write|rewrite|draft|edit|review|shorten)\b.{0,40}\b(copy|headlines?|bios?|landing[- ]page|hero|product line)\b/i.test(
      ask
    )
  ) {
    routes.push({
      id: 'jovie-copywriting',
      how: 'Use .claude/skills/copywriting/SKILL.md. Check claims against the brief, run pnpm copy:check on registered paths and pnpm output:check on the rendered draft.',
    });
  }
  return routes;
}

/** @param {string[]} argv @param {RunOptions} [options] */
export async function runAskPreflight(
  argv,
  {
    env = process.env,
    root = REPO_ROOT,
    fetchImpl = fetch,
    stdout = t => process.stdout.write(t),
    stderr = t => process.stderr.write(t),
  } = {}
) {
  const args = argv[0] === '--ask' ? argv.slice(1) : argv;
  const json = args.includes('--json');
  const ask = args
    .filter(a => a !== '--json')
    .join(' ')
    .trim();
  if (!ask) {
    stderr('usage: pnpm jovie preflight "<ask>" [--json]\n');
    return 2;
  }
  const { dir, ref } = await resolveCiSource({ env, root, fetchImpl });
  const run = spawnSync(
    process.execPath,
    [join(dir, 'lib/preflight.mjs'), '--json', ask],
    { encoding: 'utf8', env, timeout: 60_000 }
  );
  if (run.stderr) stderr(run.stderr);
  if (run.status !== 0)
    throw new Error('ask-preflight: matcher exited ' + run.status);
  const result = {
    ...JSON.parse(run.stdout),
    ci: { repo: 'JovieInc/ci', ref },
  };
  const local = jovieRoutes(ask);
  if (local.length) result.routes = [...(result.routes ?? []), ...local];
  if (json) {
    stdout(JSON.stringify(result, null, 2) + '\n');
    return 0;
  }
  const { render } = await import(join(dir, 'lib/preflight.mjs'));
  stdout(
    render(result) +
      '\n\nPre-flight receipt: ' +
      result.version +
      ' · JovieInc/ci@' +
      (ref.startsWith('local:') ? ref : ref.slice(0, 12)) +
      '\n'
  );
  return 0;
}

// An ask is free text; the content preflight takes one path. A first argument
// with whitespace that is not an existing path, or --ask, selects the ask.
export function isAskPreflight(argv, exists = existsSync) {
  const first = argv[0];
  if (first === '--ask') return true;
  return typeof first === 'string' && /\s/.test(first.trim()) && !exists(first);
}
