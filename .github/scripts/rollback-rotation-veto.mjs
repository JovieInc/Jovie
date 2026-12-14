// api-budget: vercel-api 12/hr - one immutable predecessor lookup per centralized rollback.
import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createApiClient } from '../../packages/api-client/client.ts';
import { providerSpec } from '../../packages/api-client/contract.ts';
import { defaultStore } from '../../packages/api-client/store.ts';

// Neon leak-triggered credential rotation. Replace this floor with TIM-165 generation enforcement once active.
export const NEON_LEAK_ROTATION_CUTOFF = Date.parse('2026-12-09T21:10:00Z');
const SCHEMA = 'jovie.production-rebuild-request/v1';
const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const PROJECT = /^prj_[A-Za-z0-9]+$/;
const checked = (pattern, value) =>
  typeof value === 'string' && pattern.test(value) ? value : null;

function approvedGeneration(raw) {
  try {
    const state = JSON.parse(raw);
    return state?.mode === 'ready'
      ? checked(/^v[0-9]{13}$/, state.generation)
      : null;
  } catch {
    return null;
  }
}

export async function assessRollbackDestination(env, inspect) {
  const previousDeploymentId = checked(
    DEPLOYMENT,
    env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID
  );
  const failedDeploymentId = checked(
    DEPLOYMENT,
    env.CURRENT_PRODUCTION_DEPLOYMENT_ID
  );
  const projectId = checked(PROJECT, env.VERCEL_PROJECT_ID);
  const metadata =
    previousDeploymentId && projectId
      ? await inspect(previousDeploymentId).catch(() => null)
      : null;
  const previous =
    metadata?.id === previousDeploymentId &&
    metadata?.projectId === projectId &&
    metadata?.target === 'production'
      ? metadata
      : null;
  const ageKnown =
    Number.isSafeInteger(previous?.createdAt) &&
    previous.createdAt <= Date.now();
  if (ageKnown && previous.createdAt >= NEON_LEAK_ROTATION_CUTOFF) return null;

  const authorized = checked(SHA, env.AUTHORIZED_PREDECESSOR_SHA);
  const shas = [
    previous?.meta?.githubCommitSha,
    previous?.gitSource?.sha,
  ].filter(value => value != null && value !== '');
  const sourceSha =
    authorized && shas.length && shas.every(sha => sha === authorized)
      ? authorized
      : null;
  const configGeneration = approvedGeneration(env.PRODUCTION_CONFIG_STATE);
  const identity = [SCHEMA, projectId, sourceSha, configGeneration];
  const action =
    sourceSha &&
    configGeneration &&
    projectId &&
    failedDeploymentId &&
    previousDeploymentId
      ? 'rebuild'
      : 'hold';
  if (action === 'hold') identity.push(previousDeploymentId);
  return {
    schema: SCHEMA,
    action,
    sourceSha,
    configGeneration,
    projectId,
    previousDeploymentId,
    failedDeploymentId,
    reason: ageKnown
      ? 'destination_before_rotation'
      : 'destination_age_unproven',
    fingerprint: createHash('sha256')
      .update(JSON.stringify(identity))
      .digest('hex'),
  };
}

export function createDestinationInspector(env, fetchImpl = globalThis.fetch) {
  const client = createApiClient({
    provider: 'vercel',
    credential: 'vercel-production-controller',
    store: defaultStore(env),
    authorize: headers =>
      headers.set('authorization', `Bearer ${env.VERCEL_TOKEN}`),
    fetch: (url, options) => fetchImpl(url, { ...options, redirect: 'error' }),
  });
  return async id => {
    const url = new URL(
      `/v13/deployments/${id}`,
      `https://${providerSpec('vercel').hosts[0]}`
    );
    url.searchParams.set('teamId', env.VERCEL_ORG_ID);
    const response = await client.request({
      url: url.href,
      priority: 'deploy',
      conditional: false,
      maxAttempts: 1,
      maxWaitMs: 0,
      timeoutMs: 10_000,
    });
    return response.status === 200 ? response.json() : null;
  };
}

async function main(env) {
  const request = await assessRollbackDestination(
    env,
    createDestinationInspector(env)
  );
  if (!request) return;
  appendFileSync(
    env.GITHUB_OUTPUT,
    `rotation_veto_fingerprint=${request.fingerprint}\n`
  );
  writeFileSync(
    env.PRODUCTION_REBUILD_REQUEST_PATH,
    `${JSON.stringify(request)}\n`,
    { flag: 'wx' }
  );
  console.error(
    `::error::Rollback blocked (${request.reason}); controller recovery record: ${request.action} (${request.fingerprint}). No alias write or dispatch.`
  );
  process.exitCode = 1;
}

if (import.meta.main) {
  await main(process.env).catch(() => {
    console.error(
      '::error::Rollback veto evidence could not be recorded; no alias write.'
    );
    process.exitCode = 1;
  });
}
