// api-budget: github-actions-token 300/hr - opt-in shadow; at most two exact source proof reads per admitted group
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createGitHubClient } from '../../packages/api-client/github.ts';

const keyPattern = /^[0-9a-f]{64}$/;
const shaPattern = /^[0-9a-f]{40}$/;
const positiveId = /^[1-9][0-9]*$/;
const marker = /^Lockfile source proof ([0-9a-f]{64})$/;

/**
 * @param {{
 *  api: (path: string) => Promise<any>,
 *  repository: string,
 *  head: string,
 *  number: string,
 *  combinedKey: string,
 *  combinedResult: string,
 * }} input
 */
export async function compareLockfileProof(input) {
  const { api, repository, head, number, combinedKey, combinedResult } = input;
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
    !shaPattern.test(head) ||
    !positiveId.test(number) ||
    !keyPattern.test(combinedKey) ||
    !['success', 'failure'].includes(combinedResult)
  ) {
    return { reason: 'missing-evidence' };
  }
  const endpoint = `repos/${repository}/actions`;
  try {
    const { workflow_runs: runs } = await api(
      `${endpoint}/workflows/source-validation.yml/runs?event=pull_request&head_sha=${head}&per_page=30`
    );
    const run = runs
      .filter(
        /** @param {any} candidate */
        candidate =>
          Number.isSafeInteger(candidate.id) &&
          candidate.id > 0 &&
          candidate.event === 'pull_request' &&
          candidate.path === '.github/workflows/source-validation.yml' &&
          candidate.head_sha === head &&
          candidate.repository?.full_name === repository &&
          candidate.head_repository?.full_name === repository &&
          candidate.pull_requests?.some(
            /** @param {any} pr */
            pr =>
              String(pr.number) === number &&
              pr.head?.sha === head &&
              pr.base?.ref === 'main'
          )
      )
      .sort(
        /** @param {{id: number}} a @param {{id: number}} b */
        (a, b) => b.id - a.id
      )[0];
    if (
      run?.status !== 'completed' ||
      run.conclusion !== 'success' ||
      run.run_attempt !== 1
    ) {
      return { reason: 'no-current-source-proof' };
    }
    const { jobs } = await api(
      `${endpoint}/runs/${run.id}/attempts/1/jobs?per_page=100`
    );
    const lanes = jobs.filter(
      /** @param {any} job */
      job => job.name === 'Source Validation (types)'
    );
    const job = lanes[0];
    if (
      lanes.length !== 1 ||
      job.run_id !== run.id ||
      job.run_attempt !== 1 ||
      job.head_sha !== head ||
      job.conclusion !== 'success'
    ) {
      return { reason: 'no-source-lane' };
    }
    const steps = job.steps.filter(
      /** @param {any} step */
      step => step.name?.startsWith('Lockfile source proof ')
    );
    const step = steps[0];
    const sourceKey = step?.name?.match(marker)?.[1];
    const contracts = job.steps.filter(
      /** @param {any} item */
      item => item.name === 'Run deterministic source contract'
    );
    if (
      steps.length !== 1 ||
      step.conclusion !== 'success' ||
      !sourceKey ||
      contracts.length !== 1 ||
      contracts[0].conclusion !== 'success' ||
      !(contracts[0].number < step.number)
    ) {
      return { reason: 'no-source-marker' };
    }
    return {
      reason:
        sourceKey !== combinedKey
          ? 'inputs-differ'
          : combinedResult === 'success'
            ? 'match'
            : 'verdict-mismatch',
      sourceRunId: run.id,
    };
  } catch {
    return { reason: 'api-error' };
  }
}

async function main() {
  const env = process.env;
  const enteredAt = new Date().toISOString();
  const signal = AbortSignal.timeout(4000);
  const client = createGitHubClient({ token: env.GH_TOKEN ?? '' });
  const result = await compareLockfileProof({
    api: async path => {
      const response = await client.rest('GET', path, undefined, {
        priority: 'report',
        maxAttempts: 1,
        maxWaitMs: 0,
        signal,
      });
      if (response.status !== 200) throw new Error('Proof lookup failed');
      return response.json();
    },
    repository: env.GITHUB_REPOSITORY ?? '',
    head: env.SOURCE_HEAD_SHA ?? '',
    number: env.SOURCE_PR_NUMBER ?? '',
    combinedKey: env.COMBINED_LOCKFILE_KEY ?? '',
    combinedResult: env.COMBINED_LOCKFILE_RESULT ?? '',
  });
  const disagreement = result.reason === 'verdict-mismatch';
  const exitedAt = new Date().toISOString();
  const receipt = {
    schema: 'jovie-stage-event/v1',
    entityType: 'merge-group-lockfile-proof',
    entityId: `${env.GITHUB_RUN_ID}:${env.GITHUB_RUN_ATTEMPT}`,
    enteredAt,
    exitedAt,
    actor: 'github-actions',
    outcome:
      disagreement || result.reason === 'api-error' ? 'failed' : 'completed',
    sourceReceipt: `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}`,
    headSha: env.GITHUB_SHA,
    ...result,
  };
  const lines = [
    JSON.stringify({ ...receipt, stage: 'lookup' }),
    JSON.stringify({ ...receipt, stage: 'compared', enteredAt: exitedAt }),
  ].join('\n');
  console.log(lines);
  if (env.PROOF_STAGE_EVENTS)
    appendFileSync(env.PROOF_STAGE_EVENTS, `${lines}\n`);
  if (disagreement) {
    console.error(
      '::error::Exact-input source lockfile proof disagreed with the combined-head check.'
    );
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
