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

const DEFAULT_API = 'https://api.github.com';

const required = (value, name) => {
  if (!value) throw new Error(`publish-production-deployment requires ${name}`);
  return value;
};

const githubRequest = async (
  fetchImpl,
  baseUrl,
  token,
  path,
  { method = 'GET', body } = {}
) => {
  const response = await fetchImpl(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `GitHub ${method} ${path} failed with ${response.status}: ${text.slice(0, 500)}`
    );
  }
  return text ? JSON.parse(text) : {};
};

export const RECEIPT_PREFIX = 'jovie.release-receipt/v1';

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
  token,
  environment,
  promotedSha,
  deploymentId,
  deploymentUrl,
  promotionSha,
  apiBaseUrl = DEFAULT_API,
  fetchImpl = fetch,
} = {}) {
  required(repository, 'repository');
  required(token, 'token');
  required(environment, 'environment');
  required(promotedSha, 'promotedSha');
  required(deploymentId, 'deploymentId');
  required(deploymentUrl, 'deploymentUrl');

  if (!/^[0-9a-f]{40}$/.test(promotedSha)) {
    throw new Error(`promoted SHA is not a full commit SHA: ${promotedSha}`);
  }

  const deployment = await githubRequest(
    fetchImpl,
    apiBaseUrl,
    token,
    `/repos/${repository}/deployments`,
    {
      method: 'POST',
      body: {
        ref: promotedSha,
        environment,
        description: receiptDescription({
          promotedSha,
          deploymentId,
          deploymentUrl,
          promotionSha,
        }),
        required_contexts: [],
        auto_merge: false,
        transient_environment: false,
        production_environment: true,
      },
    }
  );

  if (!deployment?.id) {
    throw new Error('GitHub did not return a deployment id');
  }

  const status = await githubRequest(
    fetchImpl,
    apiBaseUrl,
    token,
    `/repos/${repository}/deployments/${deployment.id}/statuses`,
    {
      method: 'POST',
      body: {
        state: 'success',
        environment_url: deploymentUrl,
        log_url: `https://github.com/${repository}/actions`,
        description: receiptDescription({
          promotedSha,
          deploymentId,
          deploymentUrl,
          promotionSha,
        }),
      },
    }
  );

  return {
    recordId: deployment.id,
    statusState: status?.state ?? null,
    promotedSha,
  };
}

async function main(env = process.env) {
  const result = await publishProductionDeployment({
    repository: env.GITHUB_REPOSITORY,
    token: env.GH_TOKEN,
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
    // Surface the rejection on the run page. The ledger record is bookkeeping
    // for a release that already shipped, so the workflow step is allowed to
    // continue, but a rejected receipt must never be silent.
    console.error(
      `::warning::production deployment ledger record not published: ${error.message}`
    );
    process.exit(1);
  });
}
