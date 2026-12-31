#!/usr/bin/env node
// Post-merge required suites for production mutation (JOV-18496).
// Production Controller and Production Release refuse a SHA whose applicable
// post-merge suites are red, cancelled, timed out, or still unfinished after
// the wait budget. Path-filtered suites that GitHub never started are not
// applicable. Staging release mode skips this gate.
//
//   node .github/scripts/post-merge-required-suites.mjs
//     --repo owner/name --sha <40-hex> --boundary authorize|migrate|promote
//     [--wait-seconds n] [--mode production|staging]
//     [--predecessor-sha <40-hex>]
//
// api-budget: github-actions-token 90/hr - one serialized release, three
// boundaries; each boundary lists three workflow files, plus wait polls.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { runGh } from '../../packages/api-client/gh.ts';

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const POLL_MS = 30_000;
export const APPEARANCE_GRACE_SECONDS = 180;
export const MAX_WAIT_SECONDS = 55 * 60;
export const REQUIRED_SUITES = Object.freeze([
  {
    id: 'full-route-matrix',
    name: 'Marketing heading matrix (full)',
    workflow: 'marketing-heading-matrix-full.yml',
    path: '.github/workflows/marketing-heading-matrix-full.yml',
  },
  {
    id: 'post-merge-visual-review',
    name: 'Post-merge visual review',
    workflow: 'screenshots.yml',
    path: '.github/workflows/screenshots.yml',
  },
  {
    id: 'a11y',
    name: 'A11y',
    workflow: 'visual-a11y.yml',
    path: '.github/workflows/visual-a11y.yml',
  },
]);

export function extractPushPaths(source) {
  const lines = String(source ?? '').split('\n');
  let inPush = false;
  let inPaths = false;
  const paths = [];
  for (const line of lines) {
    if (/^  push:\s*$/.test(line)) {
      inPush = true;
      inPaths = false;
      continue;
    }
    if (inPush && /^  \S/.test(line) && !line.startsWith('    ')) {
      inPush = false;
      inPaths = false;
    }
    if (inPush && /^    paths:\s*$/.test(line)) {
      inPaths = true;
      continue;
    }
    if (!inPaths) continue;
    const quoted = line.match(/^      - ['"](.+)['"]\s*$/);
    const bare = line.match(/^      - (\S+)\s*$/);
    if (quoted) {
      paths.push(quoted[1]);
      continue;
    }
    if (bare) {
      paths.push(bare[1]);
      continue;
    }
    if (/^    \S/.test(line) || /^  \S/.test(line)) inPaths = false;
  }
  return paths;
}

function globToRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '*' && pattern[i + 1] === '*') {
      source += '.*';
      i += 1;
      if (pattern[i + 1] === '/') i += 1;
      continue;
    }
    if (char === '*') {
      source += '[^/]*';
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      continue;
    }
    source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

export function fileMatchesPattern(file, pattern) {
  const normalized = pattern.includes('/') ? pattern : `**/${pattern}`;
  return globToRegExp(normalized).test(file);
}

export function pathsRequireSuite(changedFiles, patterns) {
  if (!Array.isArray(changedFiles) || !Array.isArray(patterns)) return true;
  if (patterns.length === 0) return true;
  return changedFiles.some(file => {
    let matched = false;
    for (const pattern of patterns) {
      if (pattern.startsWith('!')) {
        if (fileMatchesPattern(file, pattern.slice(1))) matched = false;
      } else if (fileMatchesPattern(file, pattern)) {
        matched = true;
      }
    }
    return matched;
  });
}

/** Whether a suite must be green on the release SHA for this production bind. */
export function suiteRequiredForRelease({
  releaseSha,
  predecessorSha,
  patterns,
  releaseChangedFiles,
  releaseRangeChangedFiles,
}) {
  const releaseFiles = Array.isArray(releaseChangedFiles)
    ? releaseChangedFiles
    : [];
  const rangeFiles = Array.isArray(releaseRangeChangedFiles)
    ? releaseRangeChangedFiles
    : releaseFiles;
  const predecessor = String(predecessorSha ?? '');
  const release = String(releaseSha ?? '');
  const pathsApply =
    SHA_PATTERN.test(predecessor) &&
    SHA_PATTERN.test(release) &&
    predecessor !== release
      ? rangeFiles
      : releaseFiles;
  return pathsRequireSuite(pathsApply, patterns);
}

export function selectSuiteRun(runs, sha) {
  const matching = (runs ?? []).filter(
    run =>
      run &&
      run.head_sha === sha &&
      typeof run.status === 'string' &&
      Number.isFinite(Number(run.id))
  );
  if (matching.length === 0) return null;
  const pushMain = matching.filter(
    run => run.event === 'push' && run.head_branch === 'main'
  );
  const pool = pushMain.length > 0 ? pushMain : matching;
  return pool.toSorted((a, b) => Number(b.id) - Number(a.id))[0];
}

export function classifySuite({
  suite,
  run,
  requiredByPath,
  waitedForAppearance,
}) {
  if (run) {
    if (run.status !== 'completed') {
      return {
        id: suite.id,
        name: suite.name,
        verdict: 'WAIT',
        reason: `${suite.id}_in_flight`,
        runId: run.id,
        status: run.status,
      };
    }
    if (run.conclusion === 'success') {
      return {
        id: suite.id,
        name: suite.name,
        verdict: 'PASS',
        reason: `${suite.id}_success`,
        runId: run.id,
        conclusion: run.conclusion,
      };
    }
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'FAIL',
      reason: `${suite.id}_${run.conclusion || 'unknown'}`,
      runId: run.id,
      conclusion: run.conclusion ?? null,
    };
  }
  if (!requiredByPath) {
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'SKIP',
      reason: `${suite.id}_not_applicable`,
    };
  }
  if (!waitedForAppearance) {
    return {
      id: suite.id,
      name: suite.name,
      verdict: 'WAIT',
      reason: `${suite.id}_awaiting_run`,
    };
  }
  return {
    id: suite.id,
    name: suite.name,
    verdict: 'FAIL',
    reason: `${suite.id}_missing`,
  };
}

export function decideSuites(results) {
  const failed = results.filter(result => result.verdict === 'FAIL');
  if (failed.length > 0) {
    return {
      verdict: 'FAIL',
      reason: failed.map(result => result.reason).join(','),
      results,
    };
  }
  const waiting = results.filter(result => result.verdict === 'WAIT');
  if (waiting.length > 0) {
    return {
      verdict: 'WAIT',
      reason: waiting.map(result => result.reason).join(','),
      results,
    };
  }
  return {
    verdict: 'PASS',
    reason: 'required_suites_green_or_skipped',
    results,
  };
}

export async function waitForSuites({
  readSnapshot,
  waitSeconds,
  appearanceGraceSeconds = APPEARANCE_GRACE_SECONDS,
  pollMs = POLL_MS,
  sleep,
  now = () => Date.now(),
}) {
  const budgetMs = Math.max(0, Number(waitSeconds) || 0) * 1000;
  const deadline = now() + budgetMs;
  const appearanceDeadline = now() + appearanceGraceSeconds * 1000;
  for (;;) {
    const snapshot = await readSnapshot();
    const waitedForAppearance =
      budgetMs === 0 || now() >= appearanceDeadline || now() >= deadline;
    const results = snapshot.suites.map(entry =>
      classifySuite({ ...entry, waitedForAppearance })
    );
    const decision = decideSuites(results);
    if (decision.verdict !== 'WAIT') return decision;
    if (now() >= deadline) {
      return {
        verdict: 'FAIL',
        reason: `wait_budget_spent:${decision.reason}`,
        results,
      };
    }
    const left = deadline - now();
    await sleep(Math.min(pollMs, left));
  }
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    if (!key?.startsWith('--') || argv[index + 1] === undefined) {
      throw new Error(`Bad argument: ${key}`);
    }
    values[key.slice(2)] = argv[index + 1];
  }
  return values;
}

async function gh(args) {
  const run = await runGh(args, { priority: 'deploy' });
  if (run.deferred || run.code !== 0) {
    throw new Error(run.stderr || 'gh failed');
  }
  return run.stdout;
}

export function changedFilesForSha(sha, cwd = process.cwd()) {
  const listed = spawnSync(
    'git',
    ['diff-tree', '--no-commit-id', '--name-only', '-r', '--first-parent', sha],
    { encoding: 'utf8', cwd }
  );
  if (listed.status !== 0) {
    throw new Error(
      listed.stderr ||
        'git diff-tree failed; fetch-depth 2 is required to grade path filters'
    );
  }
  return listed.stdout
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

export function mergeCompareFilenames(compareBody) {
  const files = new Set();
  for (const entry of compareBody?.files ?? []) {
    const name = entry?.filename;
    if (typeof name === 'string' && name.length > 0) files.add(name);
  }
  return [...files];
}

async function loadReleaseRangeChangedFiles({
  repo,
  predecessorSha,
  releaseSha,
  cwd,
}) {
  const predecessor = String(predecessorSha ?? '');
  const release = String(releaseSha ?? '');
  if (
    !SHA_PATTERN.test(predecessor) ||
    !SHA_PATTERN.test(release) ||
    predecessor === release
  ) {
    return changedFilesForSha(release, cwd);
  }
  const body = JSON.parse(
    await gh(['api', `repos/${repo}/compare/${predecessor}...${release}`])
  );
  const ranged = mergeCompareFilenames(body);
  if (ranged.length > 0) return ranged;
  return changedFilesForSha(release, cwd);
}

export function loadSuitePaths(root = process.cwd()) {
  return REQUIRED_SUITES.map(suite => ({
    suite,
    patterns: extractPushPaths(readFileSync(resolve(root, suite.path), 'utf8')),
  }));
}

async function listSuiteRuns({ repo, workflow, sha }) {
  const body = JSON.parse(
    await gh([
      'api',
      `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${sha}&per_page=20`,
    ])
  );
  return Array.isArray(body?.workflow_runs) ? body.workflow_runs : [];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const boundary = args.boundary ?? 'unspecified';
  const mode = args.mode ?? 'production';
  if (mode === 'staging') {
    process.stderr.write(
      `post-merge-required-suites PASS boundary=${boundary} reason=staging_mode\n`
    );
    return;
  }
  const repo = args.repo;
  const sha = args.sha;
  const waitSeconds = Math.min(
    MAX_WAIT_SECONDS,
    Math.max(0, Number(args['wait-seconds'] ?? 0) || 0)
  );
  let result;
  try {
    if (
      !REPO_PATTERN.test(String(repo ?? '')) ||
      !SHA_PATTERN.test(String(sha ?? ''))
    ) {
      throw new Error('repo_or_sha_missing_or_malformed');
    }
    const predecessorSha = args['predecessor-sha'];
    const releaseChangedFiles = changedFilesForSha(sha);
    const releaseRangeChangedFiles = await loadReleaseRangeChangedFiles({
      repo,
      predecessorSha,
      releaseSha: sha,
    });
    const suitePaths = loadSuitePaths();
    result = await waitForSuites({
      waitSeconds,
      appearanceGraceSeconds: waitSeconds === 0 ? 0 : APPEARANCE_GRACE_SECONDS,
      sleep: ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms)),
      readSnapshot: async () => {
        const suites = [];
        for (const { suite, patterns } of suitePaths) {
          const runs = await listSuiteRuns({
            repo,
            workflow: suite.workflow,
            sha,
          });
          suites.push({
            suite,
            run: selectSuiteRun(runs, sha),
            requiredByPath: suiteRequiredForRelease({
              releaseSha: sha,
              predecessorSha,
              patterns,
              releaseChangedFiles,
              releaseRangeChangedFiles,
            }),
          });
        }
        return { suites };
      },
    });
  } catch (error) {
    result = {
      verdict: 'FAIL',
      reason: error instanceof Error ? error.message : String(error),
      results: [],
    };
  }
  const line = `post-merge-required-suites ${result.verdict} boundary=${boundary} sha=${sha ?? ''} reason=${result.reason}`;
  process.stderr.write(`${line}\n`);
  for (const suite of result.results ?? []) {
    process.stderr.write(
      `  ${suite.id} ${suite.verdict} ${suite.reason}${suite.runId ? ` run=${suite.runId}` : ''}\n`
    );
  }
  if (result.verdict !== 'PASS') {
    process.stderr.write(
      `::error::Production mutation (${boundary}) refused: post-merge required suites ${result.verdict} (${result.reason}). Fail closed; no migration or promotion ran.\n`
    );
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `verdict=${result.verdict}\nverdict_reason=${result.reason}\n`
    );
  }
  process.exitCode = result.verdict === 'PASS' ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
