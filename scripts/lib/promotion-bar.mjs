// api-budget: github-actions-token 600/hr - up to two candidates per wake at 60 wakes/hour; one workflow read normally and up to five reads with an artifact, at report priority
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WORKFLOW } from './preflight-actions.mjs';
import { evidenceMatches } from './prepush-offload.mjs';

const SHA = /^[a-f0-9]{40}$/;
const MAX_AGE_MS = 30 * 60 * 1000;

function fresh(timestamp, now) {
  const age = now - Date.parse(timestamp);
  return age >= 0 && age <= MAX_AGE_MS;
}

function github(args) {
  return execFileSync(
    process.execPath,
    [
      fileURLToPath(
        new URL('../../packages/api-client/cli.ts', import.meta.url)
      ),
      'gh',
      '--priority',
      'report',
      '--once',
      '--',
      ...args,
    ],
    { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }
  );
}

/** A hosted preflight is a source-tree signal. It does not prove queue parity. */
/** @param {{ repository: string, head: string, now: number, gh?: typeof github }} input */
export function readPreflight({ repository, head, now, gh = github }) {
  const runs = JSON.parse(
    gh([
      'api',
      `repos/${repository}/actions/workflows/${WORKFLOW}/runs?branch=main&event=workflow_dispatch&per_page=30`,
    ])
  ).workflow_runs;
  const run = runs.find(
    candidate => candidate.display_title === `preflight ${head}`
  );
  if (
    !Number.isSafeInteger(run?.id) ||
    run.conclusion !== 'success' ||
    run.head_branch !== 'main' ||
    run.head_repository?.full_name !== repository ||
    !fresh(run.updated_at, now)
  )
    return null;

  const commit = JSON.parse(
    gh(['api', `repos/${repository}/git/commits/${head}`])
  );
  const tree = commit.tree?.sha;
  if (commit.sha !== head || !SHA.test(tree ?? '')) return null;

  const dir = mkdtempSync(join(tmpdir(), 'promotion-preflight-'));
  try {
    gh([
      'run',
      'download',
      String(run.id),
      '-R',
      repository,
      '-n',
      'preflight-evidence',
      '-D',
      dir,
    ]);
    const evidence = JSON.parse(
      readFileSync(join(dir, 'evidence.json'), 'utf8')
    );
    return evidenceMatches(evidence, { sha: head, tree }) &&
      fresh(evidence.at, now)
      ? { runId: run.id, tree }
      : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {{ repository: string, pr: number, head: string, base: string, now: number, read?: typeof readPreflight }} input */
export function promotionVerdict({
  repository,
  pr,
  head,
  base,
  now,
  read = readPreflight,
}) {
  let sourcePreflight = null;
  const reasons = [
    'queue-tree-parity-unmeasured',
    'cohort-reliability-unmeasured',
  ];
  if (!SHA.test(head ?? '') || !SHA.test(base ?? '')) {
    reasons.push('missing-revision');
  } else {
    try {
      sourcePreflight = read({ repository, head, now });
      if (!sourcePreflight) reasons.push('no-fresh-hosted-preflight');
    } catch {
      reasons.push('hosted-preflight-read-failed');
    }
  }
  return {
    schema: 'promotion-bar/v1',
    mode: 'shadow',
    repository,
    pr,
    head,
    base,
    at: new Date(now).toISOString(),
    // The existing promotion path has already verified source checks and the
    // PR Size Guard verdict. Record the evidence gap without estimating odds.
    verdict: 'HOLD',
    threshold: 0.9,
    estimatedFirstPass: null,
    sourcePreflight,
    reasons,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [repository, number, head, base] = process.argv.slice(2);
  console.log(
    JSON.stringify(
      promotionVerdict({
        repository,
        pr: Number(number),
        head,
        base,
        now: Date.now(),
      })
    )
  );
}
