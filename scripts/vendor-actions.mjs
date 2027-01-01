#!/usr/bin/env node
// api-budget: github-user-core 90/hr - on-demand unique workflow action pin existence
// JOV-8754: vendored GitHub Actions used by .github/actions/setup-node-pnpm.
//
// Every remote `uses:` costs one GITHUB_TOKEN REST call per job to download the
// action, and a composite action re-resolves its nested remote actions on each
// use. The repo bucket (5,000/h) ran dry hourly on 2026-10-21. Vendoring the
// composite's nested actions at their exact pinned SHAs removes those calls.
//
//   node scripts/vendor-actions.mjs --check
//     offline integrity check: every vendored file matches manifest.json, no
//     unlisted files, and each vendored SHA equals the SHA the workflows pin
//     for the same action (so Dependabot bumps force a refresh).
//   node scripts/vendor-actions.mjs --check-remote-pins
//     live GitHub lookup of every workflow `owner/repo@40-char-sha`. Fails on
//     422/404 (the Workflow Load Guard "No commit found for SHA" class).
//     Client deferrals and HTTP 429/503 exit 75 (`github-quota-deferred`),
//     never as a pin-existence verdict. Authenticated 403 (org IP allow lists)
//     may retry once through the shared anonymous GitHub client.
//   node scripts/vendor-actions.mjs --refresh <dir> [--sha <sha>]
//     re-fetch <dir>'s repo at the workflows' pinned SHA (or --sha), copy the
//     manifest's file list, rewrite hashes and synchronize declared pin
//     consumers (contract assertions and local-action provenance). Review like any
//     dependency bump.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path, { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  EX_TEMPFAIL,
  QUOTA_DEFERRED_MARKER,
} from './lib/github-rate-limit.mjs';

export const VENDOR_ROOT = '.github/actions/vendor';
export const MANIFEST_SCHEMA = 'jovie-vendored-actions/v1';
const BUILD_DIRECTIVES = 'remove-build-directives/v1';
// Repo-size budget (docs/ci/repository-health.md): unminified ncc/webpack
// bundles cost ~3.4 MB each. Minify keeps names and license comments, so
// stack traces and attribution survive; upstreamFiles still pins the source.
const MINIFY = 'minify/v1';
const PROCESSING = new Set([BUILD_DIRECTIVES, MINIFY]);

/** Remove build-only comments from runtime bundles; preserve licenses and tokens.
 * Parse JavaScript so comment-like strings, regexes and templates stay intact.
 * TypeScript is loaded only for refresh; offline integrity needs no dependencies.
 */
export function stripBuildDirectives(source) {
  const ts = createRequire(import.meta.url)('typescript');
  const tree = ts.createSourceFile(
    'bundle.js',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  if (tree.parseDiagnostics.length)
    throw new Error('invalid vendored JavaScript');
  const ranges = new Map();
  const collect = node => {
    for (const range of [
      ...(ts.getLeadingCommentRanges(source, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(source, node.end) ?? []),
    ]) {
      if (
        /^\s*(?:\/\/|\/\*)\s*(?:eslint-|@ts-)(?:disable|ignore|expect-error)\b/.test(
          source.slice(range.pos, range.end)
        )
      )
        ranges.set(range.pos, range);
    }
    for (const child of node.getChildren(tree)) collect(child);
  };
  collect(tree);
  let output = source;
  for (const { pos, end } of [...ranges.values()].sort((a, b) => b.pos - a.pos))
    output =
      output.slice(0, pos) +
      source.slice(pos, end).replace(/[^\r\n]/g, ' ') +
      output.slice(end);
  const lines = source.split('\n');
  return output
    .split('\n')
    .map((line, i) => (line === lines[i] ? line : line.trimEnd()))
    .join('\n');
}

/** Minify an ESM/CJS action bundle with the repo's pinned esbuild (refresh only). */
export function minifyBundle(source) {
  // esbuild is pinned via pnpm.overrides and is a direct apps/desktop dep.
  const esbuild = createRequire(
    new URL('../apps/desktop/package.json', import.meta.url)
  )('esbuild');
  return esbuild.transformSync(source, {
    minify: true,
    keepNames: true,
    legalComments: 'inline',
    platform: 'node',
    format: /^\s*import\s|^\s*export\s/m.test(source) ? 'esm' : 'cjs',
    target: 'node24',
  }).code;
}

const sha256 = path =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

function listFiles(root) {
  const out = [];
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) out.push(...listFiles(path));
    else out.push(path);
  }
  return out;
}

export function loadManifest(repoRoot) {
  return JSON.parse(
    readFileSync(resolve(repoRoot, VENDOR_ROOT, 'manifest.json'), 'utf8')
  );
}

/** Workflow Load Guard dies on these GitHub commit-lookup statuses. */
export const UNRESOLVABLE_ACTION_SHA_HTTP = new Set([404, 422]);
export { EX_TEMPFAIL };

const GH_TS = new URL('../packages/api-client/gh.ts', import.meta.url).href;
const GITHUB_TS = new URL('../packages/api-client/github.ts', import.meta.url)
  .href;
const CLIENT_TS = new URL('../packages/api-client/client.ts', import.meta.url)
  .href;
const STORE_TS = new URL('../packages/api-client/store.ts', import.meta.url)
  .href;

/** Every SHA each `owner/repo` is pinned to across workflows and actions. */
export function workflowPins(repoRoot) {
  const pins = new Map();
  const scan = dir => {
    for (const path of listFiles(resolve(repoRoot, dir))) {
      if (!/\.ya?ml$/.test(path) || path.includes(`${VENDOR_ROOT}/`)) continue;
      const text = readFileSync(path, 'utf8');
      for (const match of text.matchAll(
        /uses:\s+([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@([0-9a-f]{40})/g
      )) {
        if (!pins.has(match[1])) pins.set(match[1], new Set());
        pins.get(match[1]).add(match[2]);
      }
    }
  };
  scan('.github/workflows');
  scan('.github/actions');
  return pins;
}

/** Flatten `workflowPins()` into unique `{ repo, sha }` refs. */
export function actionPinRefs(pins) {
  return [...pins].flatMap(([repo, shas]) =>
    [...shas].map(sha => ({ repo, sha }))
  );
}

/** HTTP status from `runGh(['api', 'repos/<owner>/<repo>/commits/<sha>'])`. */
export function githubCommitHttpStatus(result) {
  const exit = result.status ?? result.code;
  if (exit === 0) return 200;
  const http = `${result.stderr ?? ''}\n${result.stdout ?? ''}`.match(
    /\bHTTP (\d{3})\b/
  );
  return http ? Number(http[1]) : 0;
}

function commitApiArgs(repo, sha) {
  return ['api', `repos/${repo}/commits/${sha}`, '--jq', '.sha'];
}

async function defaultRunGh(args, options) {
  const { runGh } = await import(GH_TS);
  return runGh(args, options);
}

export function isDeferredGhResult(result) {
  return (
    result?.deferred === true ||
    (result?.status ?? result?.code) === EX_TEMPFAIL
  );
}

/** 404/422 are pin existence; 75/429/503/0 are infrastructure. */
export function pinLookupKind(status) {
  if (status === 200) return 'ok';
  if (UNRESOLVABLE_ACTION_SHA_HTTP.has(status)) return 'unresolvable';
  if (
    status === EX_TEMPFAIL ||
    status === 429 ||
    status === 503 ||
    status === 0
  )
    return 'deferred';
  return 'lookup-failed';
}

export function unresolvablePinProblems(problems) {
  return problems.filter(problem =>
    problem.includes('unresolvable action SHA')
  );
}

export function remotePinCheckExit(problems) {
  if (unresolvablePinProblems(problems).length) return 1;
  if (problems.length) return EX_TEMPFAIL;
  return 0;
}

async function defaultPublicGitHubClient(options = {}) {
  const { createApiClient } = await import(CLIENT_TS);
  const { hashCredential } = await import(STORE_TS);
  return createApiClient({
    provider: 'github',
    credential: hashCredential('github', ''),
    fetch: options.fetchImpl ?? fetch,
  });
}

/**
 * Unauthenticated public commit lookup through the shared client with its
 * own budget identity. Authenticated `runGh` 403s on orgs with IP allow
 * lists (aquasecurity/trivy-action); anonymous REST still 200s. 404/422
 * never use this path. Shed/quota from the client is EX_TEMPFAIL, not a
 * second raw fetch.
 * @param {string} repo
 * @param {string} sha
 * @param {{
 *   client?: { request: (opts: object) => Promise<{ status: number }> },
 *   fetchImpl?: typeof fetch,
 * }} [options]
 */
export async function lookupPublicActionCommit(repo, sha, options = {}) {
  const { GITHUB_API } = await import(GITHUB_TS);
  const client = options.client ?? (await defaultPublicGitHubClient(options));
  try {
    const res = await client.request({
      url: `${GITHUB_API}/repos/${repo}/commits/${sha}`,
      method: 'GET',
      priority: 'default',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'jovie-vendor-actions',
      },
    });
    return res.status;
  } catch (error) {
    if (error?.exitCode === EX_TEMPFAIL) return EX_TEMPFAIL;
    throw error;
  }
}

/**
 * Same lookup Tim used to confirm the download-artifact pin, via runGh on
 * repos/<owner>/<repo>/commits/<sha>. 404/422 are the Workflow Load Guard
 * class and do not fall back. Client deferrals and HTTP 429/503 return
 * without a second call. Only authenticated 403 (IP allow list) uses the
 * anonymous shared client.
 * @param {string} repo
 * @param {string} sha
 * @param {{
 *   run?: (args: string[], options?: object) => Promise<{
 *     code?: number,
 *     status?: number,
 *     stdout?: string,
 *     stderr?: string,
 *     deferred?: boolean,
 *   }>,
 *   client?: { request: (opts: object) => Promise<{ status: number }> },
 *   fetchImpl?: typeof fetch,
 * }} [options]
 */
export async function lookupActionCommitGh(repo, sha, options = {}) {
  const run = options.run ?? defaultRunGh;
  const first = await run(commitApiArgs(repo, sha), { priority: 'default' });
  if (isDeferredGhResult(first)) return EX_TEMPFAIL;
  const ghStatus = githubCommitHttpStatus(first);
  if (ghStatus === 200 || UNRESOLVABLE_ACTION_SHA_HTTP.has(ghStatus))
    return ghStatus;
  if (ghStatus === 403) return lookupPublicActionCommit(repo, sha, options);
  return ghStatus;
}

/** @deprecated use lookupActionCommitGh */
export const resolveActionCommit = lookupActionCommitGh;

function pinProblem(repo, sha, status) {
  const kind = UNRESOLVABLE_ACTION_SHA_HTTP.has(status)
    ? 'unresolvable action SHA'
    : 'GitHub lookup failed';
  return `${repo}@${sha}: GitHub returned HTTP ${status} (${kind})`;
}

/**
 * Pins whose `owner/repo@sha` GitHub cannot resolve. Empty means every
 * workflow action SHA exists; a planted 036e459b-class SHA must appear.
 * 404/422 are the Workflow Load Guard class; other HTTP statuses are
 * lookup failures, not "SHA does not exist".
 */
export async function unresolvableActionPins(
  pins,
  lookup = resolveActionCommit
) {
  const results = await Promise.all(
    actionPinRefs(pins).map(async ({ repo, sha }) => ({
      repo,
      sha,
      status: await lookup(repo, sha),
    }))
  );
  return results.flatMap(({ repo, sha, status }) =>
    status === 200 ? [] : [pinProblem(repo, sha, status)]
  );
}

/** Prepare exact-SHA consumer updates before refresh mutates the vendored tree. */
export function pinConsumerUpdates(repoRoot, action, sha, paths = path) {
  return (action.pinConsumers ?? []).map(file => {
    const consumer = paths.resolve(repoRoot, file);
    const scoped = paths.relative(repoRoot, consumer);
    if (
      scoped === '..' ||
      scoped.startsWith(`..${paths.sep}`) ||
      paths.isAbsolute(scoped)
    )
      throw new Error(`${file}: pin consumer must be inside the repository`);
    const source = readFileSync(consumer, 'utf8');
    const prefix = `${action.repo}@`;
    const refs = source.split(prefix).slice(1);
    if (!refs.length || refs.some(ref => !ref.startsWith(action.sha)))
      throw new Error(`${file}: expected only ${prefix}${action.sha}`);
    return {
      path: consumer,
      source: source.replaceAll(`${prefix}${action.sha}`, `${prefix}${sha}`),
    };
  });
}

/** @returns {string[]} problems; empty when the vendored trees are intact. */
export function checkVendored(repoRoot) {
  const problems = [];
  const manifest = loadManifest(repoRoot);
  if (manifest.schema !== MANIFEST_SCHEMA) problems.push('manifest schema');
  const pins = workflowPins(repoRoot);
  const listed = new Set();
  for (const action of manifest.actions ?? []) {
    try {
      pinConsumerUpdates(repoRoot, action, action.sha);
    } catch (error) {
      problems.push(error.message);
    }
    if (action.processing && !PROCESSING.has(action.processing))
      problems.push(`${action.dir}: unknown processing ${action.processing}`);
    const base = resolve(repoRoot, VENDOR_ROOT, action.dir);
    for (const [file, hash] of Object.entries(action.files ?? {})) {
      if (
        action.processing &&
        !/^[a-f0-9]{64}$/.test(action.upstreamFiles?.[file] ?? '')
      )
        problems.push(`${action.dir}/${file}: missing upstream hash`);
      listed.add(resolve(base, file));
      let actual;
      try {
        actual = sha256(resolve(base, file));
      } catch {
        problems.push(`${action.dir}/${file}: missing`);
        continue;
      }
      if (actual !== hash)
        problems.push(`${action.dir}/${file}: hash mismatch`);
    }
    for (const pinned of pins.get(action.repo) ?? []) {
      if (pinned !== action.sha)
        problems.push(
          `${action.dir}: vendored ${action.repo}@${action.sha} but workflows pin @${pinned}; align workflow pins and run node scripts/vendor-actions.mjs --refresh ${action.dir}`
        );
    }
  }
  for (const path of listFiles(resolve(repoRoot, VENDOR_ROOT))) {
    if (path.endsWith('/manifest.json')) continue;
    if (!listed.has(path))
      problems.push(`${relative(repoRoot, path)}: not in manifest`);
  }
  return problems;
}

function refresh(repoRoot, dir, shaOverride) {
  const manifest = loadManifest(repoRoot);
  const action = manifest.actions.find(item => item.dir === dir);
  if (!action) throw new Error(`unknown vendored action ${dir}`);
  if (action.processing && !PROCESSING.has(action.processing))
    throw new Error(`unknown processing ${action.processing}`);
  const pins = workflowPins(repoRoot).get(action.repo);
  if (!shaOverride && pins && pins.size > 1)
    throw new Error(
      `${action.repo}: conflicting workflow pins; align them or select --sha explicitly`
    );
  const sha = shaOverride ?? pins?.values().next().value ?? action.sha;
  const consumers = pinConsumerUpdates(repoRoot, action, sha);
  const work = mkdtempSync(join(tmpdir(), 'vendor-action-'));
  try {
    execFileSync('git', ['init', '-q', work]);
    execFileSync('git', [
      '-C',
      work,
      'fetch',
      '-q',
      '--depth',
      '1',
      `https://github.com/${action.repo}`,
      sha,
    ]);
    execFileSync('git', ['-C', work, 'checkout', '-q', 'FETCH_HEAD']);
    const base = resolve(repoRoot, VENDOR_ROOT, dir);
    rmSync(base, { recursive: true, force: true });
    const files = {};
    const upstreamFiles = {};
    for (const file of Object.keys(action.files)) {
      const target = resolve(base, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(work, file.replace(/^/, '')), target);
      upstreamFiles[file] = sha256(target);
      if (action.processing === BUILD_DIRECTIVES && file.endsWith('.js'))
        writeFileSync(
          target,
          stripBuildDirectives(readFileSync(target, 'utf8'))
        );
      if (action.processing === MINIFY && file.endsWith('.js'))
        writeFileSync(target, minifyBundle(readFileSync(target, 'utf8')));
      files[file] = sha256(target);
    }
    for (const consumer of consumers)
      writeFileSync(consumer.path, consumer.source);
    action.sha = sha;
    action.files = files;
    if (action.processing) action.upstreamFiles = upstreamFiles;
    writeFileSync(
      resolve(repoRoot, VENDOR_ROOT, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`
    );
    console.log(`refreshed ${dir} at ${action.repo}@${sha}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2);
  const repoRoot = process.cwd();
  if (argv[0] === '--check') {
    const problems = checkVendored(repoRoot);
    for (const problem of problems) console.error(`::error::${problem}`);
    process.exit(problems.length ? 1 : 0);
  } else if (argv[0] === '--check-remote-pins') {
    const problems = await unresolvableActionPins(workflowPins(repoRoot));
    const exit = remotePinCheckExit(problems);
    const log =
      exit === EX_TEMPFAIL
        ? line => console.error(`::warning::${QUOTA_DEFERRED_MARKER}: ${line}`)
        : line => console.error(`::error::${line}`);
    for (const problem of problems) log(problem);
    process.exit(exit);
  } else if (argv[0] === '--refresh' && argv[1]) {
    const shaIndex = argv.indexOf('--sha');
    refresh(repoRoot, argv[1], shaIndex > 0 ? argv[shaIndex + 1] : undefined);
  } else {
    console.error(
      'usage: vendor-actions.mjs --check | --check-remote-pins | --refresh <dir> [--sha <sha>]'
    );
    process.exit(2);
  }
}
