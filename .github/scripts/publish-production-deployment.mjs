#!/usr/bin/env node
// Publish the authoritative production deployment record for the generation that
// actually reached jov.ie.
//
// GitHub stamps a Deployment record for every job that declares an environment,
// using the *workflow run's* head SHA. For a controller-dispatched release that
// head SHA is main's tip at dispatch, not the generation promoted, and every
// non-deploying job bound to the environment stamps its own copy. The result is
// a ledger of "Production – jovie" records that names commits which were never
// live.
//
// This script writes the record that means what readers assume every record
// means: ref = the promoted SHA, success, with the immutable URL. Because it is
// written after the alias is verified, it is the newest successful record for
// the environment, which is the one the deployments page and the API readers
// treat as current.
//
// GitHub calls go through the client layer (`runGh`), so admission, retries and
// the shared budget apply (.claude/rules/external-apis.md).
//
// api-budget: github-actions-token 6/hr - one release spends two of these writes
// (the deployment and its status); three releases an hour is the busiest cadence
// observed, and the script runs only from the release's own job.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGh } from '../../packages/api-client/gh.ts';

export const RECEIPT_PREFIX = 'jovie.release-receipt/v1';

const required = (value, name) => {
  if (!value) throw new Error(`publish-production-deployment requires ${name}`);
  return value;
};

/** POST the JSON body through the client layer with deploy priority. */
export async function ghApi(args, body) {
  const dir = mkdtempSync(join(tmpdir(), 'jovie-release-receipt-'));
  const file = join(dir, 'body.json');
  writeFileSync(file, JSON.stringify(body));
  try {
    const result = await runGh([...args, '--input', file], {
      priority: 'deploy',
    });
    if (result.code !== 0) {
      throw new Error(
        `gh ${args.join(' ')} failed with exit ${result.code}: ${result.stderr.trim().slice(0, 500)}`
      );
    }
    return result.stdout.trim() ? JSON.parse(result.stdout) : {};
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function receiptDescription({
  promotedSha,
  deploymentId,
  deploymentUrl,
  promotionSha,
}) {
  return [
    `${RECEIPT_PREFIX} sha=${promotedSha}`,
    `deployment=${deploymentId}`,
    `url=${deploymentUrl}`,
    promotionSha === promotedSha
      ? 'promotion_sha=matches'
      : `promotion_sha=${promotionSha}`,
  ].join(' ');
}

export async function publishProductionDeployment({
  repository,
  environment,
  promotedSha,
  deploymentId,
  deploymentUrl,
  promotionSha,
  gh = ghApi,
} = {}) {
  required(repository, 'repository');
  required(environment, 'environment');
  required(promotedSha, 'promotedSha');
  required(deploymentId, 'deploymentId');
  required(deploymentUrl, 'deploymentUrl');

  if (!/^[0-9a-f]{40}$/.test(promotedSha)) {
    throw new Error(`promoted SHA is not a full commit SHA: ${promotedSha}`);
  }

  const description = receiptDescription({
    promotedSha,
    deploymentId,
    deploymentUrl,
    promotionSha,
  });

  const deployment = await gh(
    ['api', '--method', 'POST', `repos/${repository}/deployments`],
    {
      ref: promotedSha,
      environment,
      description,
      required_contexts: [],
      auto_merge: false,
      transient_environment: false,
      production_environment: true,
    }
  );

  if (!deployment?.id) {
    throw new Error('GitHub did not return a deployment id');
  }

  await gh(
    [
      'api',
      '--method',
      'POST',
      `repos/${repository}/deployments/${deployment.id}/statuses`,
    ],
    {
      state: 'success',
      environment_url: deploymentUrl,
      log_url: `https://github.com/${repository}/actions`,
      description,
    }
  );

  return { recordId: deployment.id, statusState: 'success', promotedSha };
}

async function main(env = process.env) {
  const result = await publishProductionDeployment({
    repository: env.GITHUB_REPOSITORY,
    environment: env.PRODUCTION_ENVIRONMENT,
    promotedSha: env.PROMOTED_SHA,
    deploymentId: env.PRODUCTION_DEPLOYMENT_ID,
    deploymentUrl: env.PRODUCTION_DEPLOYMENT_URL,
    promotionSha: env.PROMOTION_SHA,
  });
  console.log(
    `Published production deployment record ${result.recordId} for ${result.promotedSha}`
  );
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split('/').pop())
) {
  main().catch(error => {
    // A rejected receipt must never be silent: the job fails and the run page
    // carries GitHub's own error.
    console.error(
      `::error::production deployment ledger record not published: ${error.message}`
    );
    process.exit(1);
  });
}
