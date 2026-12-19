// api-budget: vercel-api 102/hr - up to two guarded recoveries per hour, each with 25 bounded reads and one non-retrying mutation.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import protectedOrigin from '../../apps/web/scripts/vercel-protected-origin.cjs';
import { createApiClient } from '../../packages/api-client/client.ts';
import { providerSpec } from '../../packages/api-client/contract.ts';

import { NEON_LEAK_ROTATION_CUTOFF } from './rollback-rotation-veto.mjs';

const {
  assertExactProbeResponse,
  bootstrapOriginBoundAccess,
  createAbsoluteDeadline,
  isExactVercelDeploymentUrl,
  verifyPublicDeploymentSurfaces,
} = protectedOrigin;
const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT_ID = /^dpl_[a-zA-Z0-9]+$/;
const PROJECT_ID = /^prj_[a-zA-Z0-9]+$/;
const CONFIG_GENERATION = /^v[0-9]{13}$/;
const CANONICAL_ORIGIN = 'https://jov.ie';
const PROVIDER = 'vercel';
const PROVIDER_ORIGIN = `https://${providerSpec(PROVIDER).hosts[0]}`;

export function approvedGeneration(raw) {
  try {
    const state = JSON.parse(raw);
    if (
      state?.mode === 'ready' &&
      CONFIG_GENERATION.test(state.generation ?? '')
    ) {
      return state.generation;
    }
  } catch {}
  return null;
}

function isReadyProduction(deployment, id, projectId) {
  return (
    deployment?.id === id &&
    deployment.projectId === projectId &&
    deployment.readyState === 'READY' &&
    deployment.target === 'production'
  );
}

function isPostRotation(deployment) {
  return (
    Number.isSafeInteger(deployment.createdAt) &&
    deployment.createdAt >= NEON_LEAK_ROTATION_CUTOFF &&
    deployment.createdAt <= Date.now()
  );
}

function commitMatches(deployment, sha) {
  const evidence = [
    deployment.meta?.githubCommitSha,
    deployment.gitSource?.sha,
  ].filter(value => value != null && value !== '');
  return evidence.length > 0 && evidence.every(value => value === sha);
}

function destinationOrigin(deployment) {
  if (typeof deployment.url !== 'string') return null;
  if (!/^[a-z0-9-]+\.vercel\.app$/.test(deployment.url)) return null;
  const origin = `https://${deployment.url}`;
  return isExactVercelDeploymentUrl(origin) ? origin : null;
}

function recovery(config, reason) {
  const sourceSha =
    SHA.test(config.authorizedSha ?? '') &&
    config.authorizedSha === config.previousSha
      ? config.authorizedSha
      : null;
  const configGeneration = CONFIG_GENERATION.test(config.generation ?? '')
    ? config.generation
    : null;
  const projectId = PROJECT_ID.test(config.projectId ?? '')
    ? config.projectId
    : null;
  const previousDeploymentId = DEPLOYMENT_ID.test(config.previousId ?? '')
    ? config.previousId
    : null;
  const failedDeploymentId = DEPLOYMENT_ID.test(config.currentId ?? '')
    ? config.currentId
    : null;
  const ready = Boolean(
    projectId &&
      sourceSha &&
      configGeneration &&
      previousDeploymentId &&
      failedDeploymentId
  );
  const key = ready
    ? [projectId, sourceSha, configGeneration]
    : [
        projectId,
        sourceSha,
        configGeneration,
        previousDeploymentId,
        failedDeploymentId,
      ];
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(['jovie.production-rebuild-request/v1', ...key]))
    .digest('hex');
  return {
    schema: 'jovie.production-rebuild-request/v1',
    action: ready ? 'rebuild' : 'hold',
    sourceSha,
    configGeneration,
    projectId,
    previousDeploymentId,
    failedDeploymentId,
    reason,
    fingerprint,
  };
}

export async function guardRollback(config, ops) {
  if (config.enforce !== 'true') return { outcome: 'disabled' };
  if (config.runAttempt !== '1') return { outcome: 'rerun_held' };
  const blocked = reason => ({
    outcome: 'blocked',
    request: recovery(config, reason),
  });
  if (
    !DEPLOYMENT_ID.test(config.previousId ?? '') ||
    !DEPLOYMENT_ID.test(config.currentId ?? '') ||
    config.previousId === config.currentId ||
    !SHA.test(config.previousSha ?? '') ||
    config.previousSha !== config.authorizedSha ||
    !PROJECT_ID.test(config.projectId ?? '')
  ) {
    return blocked('predecessor_identity_unproven');
  }
  if (config.initialLeaseOutcome !== 'success') {
    return blocked('canonical_ownership_unproven');
  }

  const previous = await ops.inspect(config.previousId).catch(() => null);
  if (
    !isReadyProduction(previous, config.previousId, config.projectId) ||
    !commitMatches(previous, config.previousSha)
  ) {
    return blocked('destination_identity_unproven');
  }
  if (!isPostRotation(previous)) {
    return blocked('destination_before_rotation_or_age_unknown');
  }
  if (
    !CONFIG_GENERATION.test(config.generation ?? '') ||
    previous.meta?.jovieConfigGeneration !== config.generation
  ) {
    return blocked('destination_config_generation_unproven');
  }
  const origin = destinationOrigin(previous);
  if (!origin) return blocked('destination_origin_untrusted');
  if (
    !(await ops
      .probeDestination(origin, config.previousSha, config.previousId)
      .catch(() => false))
  ) {
    return blocked('destination_runtime_unhealthy');
  }
  if (!(await ops.ownsAlias().catch(() => false))) {
    return { ...blocked('canonical_ownership_unproven'), aliasRecheck: true };
  }

  await ops.rollback(config.previousId).catch(() => undefined);
  if (
    await ops
      .reconcile(config.previousId, config.previousSha)
      .catch(() => false)
  ) {
    return { outcome: 'rolled_back' };
  }
  return { outcome: 'rollback_unconfirmed' };
}

async function exactJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  assertExactProbeResponse(response, url);
  return jsonWhenOk(response);
}

function jsonWhenOk(response) {
  if (
    response.status !== 200 ||
    !response.headers
      .get('content-type')
      ?.toLowerCase()
      .includes('application/json')
  )
    return null;
  return response.json();
}

export function createRollbackOps(env, fetchImpl = globalThis.fetch, store) {
  const refuseRedirect = async (url, options) => {
    const response = await fetchImpl(url, { ...options, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new Error('Rollback probe must not redirect.');
    }
    return response;
  };
  const provider = createApiClient({
    provider: PROVIDER,
    credential: 'controller-production-alias-lease',
    store,
    authorize: headers =>
      headers.set('Authorization', `Bearer ${env.VERCEL_TOKEN}`),
    fetch: async (url, options) => {
      const response = await refuseRedirect(url, options);
      assertExactProbeResponse(response, url);
      return response;
    },
    log: () => {},
  });
  async function providerRequest(method, path) {
    const { VERCEL_TOKEN: token, VERCEL_ORG_ID: orgId } = env;
    if (!token || !/^[a-zA-Z0-9_-]+$/.test(orgId ?? '')) {
      throw new Error('Vercel rollback scope is unavailable.');
    }
    const url = new URL(path, PROVIDER_ORIGIN);
    url.searchParams.set(orgId.startsWith('team_') ? 'teamId' : 'slug', orgId);
    const write = method === 'POST';
    return provider.request({
      url: url.href,
      method,
      headers: write
        ? { 'Content-Type': 'application/json' }
        : { 'Cache-Control': 'no-store, no-cache' },
      body: write ? '{}' : undefined,
      priority: 'deploy',
      conditional: false,
      coalesce: false,
      idempotent: !write,
      write,
      maxAttempts: write ? 1 : 2,
      maxWaitMs: write ? 0 : 2_000,
      timeoutMs: write ? 15_000 : 10_000,
    });
  }
  async function inspect(idOrHost) {
    if (idOrHost !== 'jov.ie' && !DEPLOYMENT_ID.test(idOrHost ?? ''))
      return null;
    return jsonWhenOk(
      await providerRequest('GET', `/v13/deployments/${idOrHost}`)
    );
  }
  const isCanonical = async id =>
    isReadyProduction(await inspect('jov.ie'), id, env.VERCEL_PROJECT_ID);
  return {
    inspect,
    async ownsAlias() {
      execFileSync(
        process.execPath,
        ['.github/scripts/production-alias-lease.mjs', 'check'],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          env,
          timeout: 20_000,
        }
      );
      return true;
    },
    async probeDestination(origin, expectedCommitSha, id) {
      const deadline = createAbsoluteDeadline(45_000, 'Rollback destination');
      try {
        const { buildInfo, cookieHeader } = await bootstrapOriginBoundAccess(
          origin,
          {
            fetchImpl: refuseRedirect,
            bypassSecret: env.VERCEL_AUTOMATION_BYPASS_SECRET,
            expectedDeploymentOrigin: origin,
            expectedCommitSha,
            expectedEnvironment: 'production',
            deadline,
          }
        );
        if (buildInfo.deploymentId !== id) return false;
        await verifyPublicDeploymentSurfaces(origin, {
          cookieHeader,
          fetchImpl: refuseRedirect,
          deadline,
          attempts: 1,
        });
        return true;
      } finally {
        deadline.dispose();
      }
    },
    async rollback(id) {
      if (
        !DEPLOYMENT_ID.test(id ?? '') ||
        !PROJECT_ID.test(env.VERCEL_PROJECT_ID ?? '')
      ) {
        throw new Error('Invalid Vercel rollback identity.');
      }
      await providerRequest(
        'POST',
        `/v9/projects/${env.VERCEL_PROJECT_ID}/rollback/${id}`
      );
    },
    async reconcile(id, sha) {
      const headers = { 'Cache-Control': 'no-store, no-cache' };
      for (let attempt = 0; attempt < 12; attempt += 1) {
        if (await isCanonical(id).catch(() => false)) {
          const cacheBust = `rollback=${Date.now()}`;
          const build = await exactJson(
            fetchImpl,
            new URL(`/api/health/build-info?${cacheBust}`, CANONICAL_ORIGIN),
            { headers }
          ).catch(() => null);
          const health = await exactJson(
            fetchImpl,
            new URL(`/api/health/deploy?${cacheBust}`, CANONICAL_ORIGIN),
            { headers }
          ).catch(() => null);
          if (
            build?.deploymentId === id &&
            build.commitSha === sha &&
            build.environment === 'production' &&
            health?.healthy === true &&
            (await isCanonical(id).catch(() => false))
          )
            return true;
        }
        if (attempt < 11) await sleep(5000);
      }
      return false;
    },
  };
}

async function main(env) {
  if (process.argv.length !== 2)
    throw new Error('Unsupported rollback command.');
  const result = await guardRollback(
    {
      enforce: env.PRODUCTION_ALIAS_LEASE_ENFORCE,
      runAttempt: env.GITHUB_RUN_ATTEMPT,
      initialLeaseOutcome: env.PRODUCTION_ALIAS_LEASE_OUTCOME,
      currentId: env.EXPECTED_PRODUCTION_DEPLOYMENT_ID,
      previousId: env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID,
      previousSha: env.PREVIOUS_PRODUCTION_SHA,
      authorizedSha: env.AUTHORIZED_PREDECESSOR_SHA,
      generation: approvedGeneration(env.PRODUCTION_CONFIG_STATE),
      projectId: env.VERCEL_PROJECT_ID,
    },
    createRollbackOps(env)
  );
  if (result.outcome === 'rolled_back') {
    appendFileSync(env.GITHUB_OUTPUT, 'rolled_back=true\n');
    console.log('Rollback verified on the exact canonical deployment.');
    return;
  }
  if (result.request) {
    const { action, sourceSha, fingerprint, reason } = result.request;
    if (result.aliasRecheck)
      appendFileSync(env.GITHUB_OUTPUT, 'alias_recheck=true\n');
    writeFileSync(
      env.PRODUCTION_REBUILD_REQUEST_PATH,
      `${JSON.stringify(result.request)}\n`,
      { flag: 'wx' }
    );
    appendFileSync(
      env.GITHUB_OUTPUT,
      `recovery_action=${action}\nrecovery_sha=${sourceSha ?? ''}\nrecovery_fingerprint=${fingerprint}\n`
    );
    console.error(
      `::error::Rollback blocked (${reason}); controller recovery record: ${action} (${fingerprint}). No dispatch performed.`
    );
  } else {
    console.error(
      `::error::Rollback ${result.outcome}; reconcile with the Production Controller before any further mutation.`
    );
  }
  process.exitCode = 1;
}

if (import.meta.main) {
  await main(process.env).catch(() => {
    console.error(
      '::error::Rollback could not produce a trustworthy result; no retry was attempted.'
    );
    process.exitCode = 1;
  });
}
