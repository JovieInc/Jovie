/**
 * JOV-13081. Advisory only. Run this copy from the exact merge-group base.
 * api-budget: github-actions-token 300/hr - bounded shadow lookup, up to five calls per merge group.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createGitHubClient } from '../../packages/api-client/github.ts';

const workflow = '.github/workflows/ci.yml';
const lane = 'Ovie Typecheck (combined)';
const step = 'Typecheck independent Ovie app';
const runner = 'ubuntu-latest';
const sha = /^[0-9a-f]{40}$/;

const miss = reason => ({ reason, wouldSkipMinutes: 0 });

export async function measureProof({
  api,
  repository,
  base,
  head,
  laneDefinitionHash,
}) {
  if (!sha.test(base) || !sha.test(head) || !sha.test(laneDefinitionHash)) {
    return miss('missing-key');
  }
  try {
    const commit = await api(`git/commits/${head}`);
    const tree = commit.tree?.sha;
    if (
      commit.sha !== head ||
      !sha.test(tree) ||
      commit.parents?.[0]?.sha !== base
    ) {
      return miss('unsupported-ancestry');
    }
    const definition = await api(`contents/${workflow}?ref=${head}`);
    if (definition.sha !== laneDefinitionHash) return miss('workflow-changed');

    const { workflow_runs: runs } = await api(
      'actions/workflows/ci.yml/runs?event=merge_group&status=completed&per_page=50'
    );
    const prior = runs.find(
      run =>
        run.head_sha !== head &&
        Number.isSafeInteger(run.id) &&
        run.event === 'merge_group' &&
        run.status === 'completed' &&
        run.conclusion === 'success' &&
        run.run_attempt === 1 &&
        run.path === workflow &&
        run.head_repository?.full_name === repository &&
        run.head_branch?.startsWith('gh-readonly-queue/main/') &&
        run.head_branch?.endsWith(`-${base}`) &&
        sha.test(run.head_sha) &&
        run.head_commit?.id === run.head_sha &&
        run.head_commit?.tree_id === tree
    );
    if (!prior) return miss('no-prior-run');

    const priorCommit = await api(`git/commits/${prior.head_sha}`);
    if (
      priorCommit.sha !== prior.head_sha ||
      priorCommit.tree?.sha !== tree ||
      priorCommit.parents?.[0]?.sha !== base
    ) {
      return miss('prior-key-mismatch');
    }

    // Same tree implies the same workflow blob and all in-tree lane inputs.
    // Attempt one excludes jobs carried over by a partial rerun.
    const { jobs } = await api(
      `actions/runs/${prior.id}/attempts/1/jobs?per_page=100`
    );
    const matches = jobs.filter(job => job.name === lane);
    const job = matches[0];
    if (
      matches.length !== 1 ||
      job.conclusion !== 'success' ||
      job.labels?.length !== 1 ||
      job.labels[0] !== runner
    ) {
      return miss('no-green-lane');
    }
    const steps = job.steps?.filter(item => item.name === step) ?? [];
    const execution = steps[0];
    if (steps.length !== 1 || execution.conclusion !== 'success')
      return miss('lane-did-not-run');
    const seconds =
      (Date.parse(execution.completed_at) - Date.parse(execution.started_at)) /
      1000;
    if (!Number.isFinite(seconds) || seconds <= 0)
      return miss('missing-duration');
    return {
      reason: 'match',
      wouldSkipMinutes: seconds / 60,
      proofRunId: prior.id,
      key: { tree, base, laneDefinitionHash, runner },
    };
  } catch {
    return miss('api-error');
  }
}

async function main(env) {
  const startedAt = new Date().toISOString();
  let result;
  try {
    const { merge_group: group } = JSON.parse(
      readFileSync(env.GITHUB_EVENT_PATH, 'utf8')
    );
    const base = group.base_sha;
    const head = group.head_sha;
    if (
      env.GITHUB_EVENT_NAME !== 'merge_group' ||
      group.base_ref !== 'refs/heads/main' ||
      !sha.test(base) ||
      head !== env.GITHUB_SHA ||
      execFileSync('git', ['rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim() !== base
    ) {
      throw new Error('untrusted context');
    }
    const laneDefinitionHash = execFileSync(
      'git',
      ['rev-parse', `HEAD:${workflow}`],
      {
        encoding: 'utf8',
      }
    ).trim();
    const signal = AbortSignal.timeout(15_000);
    const github = createGitHubClient({ token: env.GH_TOKEN ?? '' });
    const api = async path => {
      const response = await github.rest(
        'GET',
        `repos/${env.GITHUB_REPOSITORY}/${path}`,
        undefined,
        {
          priority: 'report',
          maxAttempts: 1,
          maxWaitMs: 0,
          signal,
        }
      );
      if (response.status < 200 || response.status >= 300) {
        throw new Error('GitHub lookup failed');
      }
      return response.json();
    };
    result = await measureProof({
      api,
      repository: env.GITHUB_REPOSITORY,
      base,
      head,
      laneDefinitionHash,
    });
  } catch {
    result = miss('untrusted-context');
  }
  const receipt = {
    schema: 'jovie-stage-event/v1',
    entityType: 'merge-group-proof-shadow',
    entityId: `${env.GITHUB_RUN_ID}:${env.GITHUB_RUN_ATTEMPT}`,
    stage: 'lookup',
    enteredAt: startedAt,
    exitedAt: new Date().toISOString(),
    actor: 'github-actions',
    outcome:
      result.reason === 'api-error' || result.reason === 'untrusted-context'
        ? 'failed'
        : 'completed',
    sourceReceipt: `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}`,
  };
  const line = JSON.stringify({
    ...receipt,
    headSha: env.GITHUB_SHA,
    ...result,
  });
  console.log(line);
  const recorded = {
    ...receipt,
    stage: 'recorded',
    enteredAt: receipt.exitedAt,
  };
  appendFileSync(
    'stage-events.ndjson',
    line + '\n' + JSON.stringify(recorded) + '\n'
  );
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      `Shadow proof (${lane}): **${result.wouldSkipMinutes.toFixed(2)}** would-skip runner minutes (${result.reason}).\n`
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main(process.env);
}
