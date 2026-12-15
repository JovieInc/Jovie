#!/usr/bin/env node
// api-budget: vercel-api 48/hr - two uncached reads per release boundary, up to two attempts each, under the serialized production lease.
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApiClient } from '../../packages/api-client/client.ts';
import { providerSpec } from '../../packages/api-client/contract.ts';

const SCHEMA = 'jovie-production-alias-lease/v1';
const PROVIDER = 'vercel';
const VERCEL_ORIGIN = `https://${providerSpec(PROVIDER).hosts[0]}`;
const LEASE_MS = 2 * 60 * 60 * 1000;
const DIGEST = /^[0-9a-f]{64}$/;
const GENERATION = /^v[0-9]{13}$/;
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]{1,128}$/;
const PROJECT_ID = /^prj_[A-Za-z0-9]{1,128}$/;
const FAILURE = {
  invalid: 'production_alias_lease_invalid',
  expired: 'production_alias_lease_expired',
  unverified: 'production_alias_lease_unverified',
  mutated: 'external_alias_mutation',
};

const matches = (pattern, value) =>
  typeof value === 'string' && pattern.test(value);
const hasIdentity = (value, identity) =>
  Object.entries(identity).every(
    ([key, expected]) => expected === undefined || value?.[key] === expected
  );
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const isGeneration = value => value === null || matches(GENERATION, value);

function configFromEnvironment(mode, env) {
  const explicitRun = env.PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ID || undefined;
  const explicitAttempt =
    env.PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ATTEMPT || undefined;
  const identity = {
    schema: SCHEMA,
    alias: env.PRODUCTION_DOMAIN ?? 'jov.ie',
    projectId: env.VERCEL_PROJECT_ID,
    orgId: env.VERCEL_ORG_ID,
    environment: 'production',
    commitSha: env.EXPECTED_COMMIT_SHA,
    configGeneration: env.PRODUCTION_CONFIG_GENERATION || undefined,
    artifactInputDigest: env.PRODUCTION_ALIAS_INPUT_DIGEST || undefined,
    promotedDeploymentId: env.EXPECTED_PRODUCTION_DEPLOYMENT_ID,
    previousDeploymentId:
      mode === 'check-previous'
        ? undefined
        : env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID || undefined,
    runId: explicitRun ?? env.GITHUB_RUN_ID,
    runAttempt: explicitAttempt ?? env.GITHUB_RUN_ATTEMPT,
  };

  const required = {
    runId: /^[1-9][0-9]{0,19}$/,
    runAttempt: /^[1-9][0-9]{0,9}$/,
    commitSha: /^[0-9a-f]{40}$/,
    promotedDeploymentId: DEPLOYMENT_ID,
    projectId: PROJECT_ID,
    orgId: /^[A-Za-z0-9_-]{1,128}$/,
    alias:
      /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
  };
  const optional = {
    configGeneration: GENERATION,
    artifactInputDigest: DIGEST,
    previousDeploymentId: DEPLOYMENT_ID,
  };
  const localOnly = mode === 'observe' || mode === 'record-mismatch';
  if (
    (!localOnly && !['write', 'check', 'check-previous'].includes(mode)) ||
    (!localOnly && !env.VERCEL_TOKEN) ||
    Boolean(explicitRun) !== Boolean(explicitAttempt) ||
    (mode === 'write' && (explicitRun || !identity.artifactInputDigest)) ||
    Object.entries(required).some(
      ([key, rule]) => !matches(rule, identity[key])
    ) ||
    Object.entries(optional).some(
      ([key, rule]) =>
        identity[key] !== undefined && !matches(rule, identity[key])
    )
  ) {
    return null;
  }
  return {
    identity,
    path: env.PRODUCTION_ALIAS_LEASE_PATH ?? 'production-alias-lease.json',
    invalidationPath:
      env.RUNNER_TEMP &&
      join(env.RUNNER_TEMP, 'production-alias-observed-invalid.json'),
    localOnly,
  };
}

function validateReceipt(path, identity, now) {
  try {
    const receipt = readJson(path);
    if (
      !hasIdentity(receipt, identity) ||
      !matches(DEPLOYMENT_ID, receipt.previousDeploymentId) ||
      !matches(DIGEST, receipt.artifactInputDigest) ||
      !isGeneration(receipt.configGeneration) ||
      !Number.isSafeInteger(receipt.issuedAtMs) ||
      receipt.issuedAtMs <= 0 ||
      receipt.issuedAtMs > now ||
      receipt.expiresAtMs !== receipt.issuedAtMs + LEASE_MS
    ) {
      return { failure: FAILURE.invalid };
    }
    return receipt;
  } catch {
    return { failure: FAILURE.invalid };
  }
}

function writeReceipt(path, receipt) {
  const temporaryDir = mkdtempSync(join(dirname(path), '.alias-lease-'));
  try {
    const temporaryFile = join(temporaryDir, 'receipt.json');
    writeFileSync(temporaryFile, `${JSON.stringify(receipt, null, 2)}\n`, {
      mode: 0o600,
    });
    renameSync(temporaryFile, path);
  } finally {
    rmSync(temporaryDir, { recursive: true, force: true });
  }
}

function invalidationIdentity(receipt) {
  return {
    schema: 'jovie-production-alias-invalidation/v1',
    alias: receipt.alias,
    projectId: receipt.projectId,
    runId: receipt.runId,
    runAttempt: receipt.runAttempt,
    issuedAtMs: receipt.issuedAtMs,
    promotedDeploymentId: receipt.promotedDeploymentId,
  };
}

function readInvalidation(path, receipt) {
  if (!path) return null;
  let evidence;
  try {
    evidence = readJson(path);
  } catch (error) {
    return error?.code === 'ENOENT' ? null : { failure: FAILURE.invalid };
  }
  const { expectedDeploymentId, observedDeploymentId } = evidence ?? {};
  if (
    !hasIdentity(evidence, invalidationIdentity(receipt)) ||
    ![receipt.previousDeploymentId, receipt.promotedDeploymentId].includes(
      expectedDeploymentId
    ) ||
    (observedDeploymentId !== null &&
      !matches(DEPLOYMENT_ID, observedDeploymentId))
  ) {
    return { failure: FAILURE.invalid };
  }
  return {
    failure: FAILURE.mutated,
    expectedDeploymentId,
    observedDeploymentId,
  };
}

function invalidate(path, receipt, result) {
  const failure = { ...result, failure: FAILURE.mutated };
  try {
    if (path) {
      writeReceipt(path, {
        ...invalidationIdentity(receipt),
        expectedDeploymentId: result.expectedDeploymentId,
        observedDeploymentId: result.observedDeploymentId ?? null,
      });
    }
  } catch {
    return { ...failure, invalidationWriteFailed: true };
  }
  return failure;
}

function providerClient(token) {
  return createApiClient({
    provider: PROVIDER,
    credential: 'controller-production-alias-lease',
    authorize: headers => headers.set('Authorization', `Bearer ${token}`),
    fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
    log: () => {},
  });
}

async function providerResource(client, orgId, path) {
  const url = new URL(path, VERCEL_ORIGIN);
  url.searchParams.set(orgId.startsWith('team_') ? 'teamId' : 'slug', orgId);
  try {
    const response = await client.request({
      url: url.href,
      headers: { 'Cache-Control': 'no-cache' },
      priority: 'deploy',
      conditional: false,
      maxAttempts: 2,
      maxWaitMs: 2_000,
      timeoutMs: 5_000,
    });
    return response.status === 200 ? response.json() : null;
  } catch {
    return null;
  }
}

export async function runAliasLease(
  mode,
  {
    env = process.env,
    now = Date.now,
    createClient = providerClient,
    observedDeploymentId,
  } = {}
) {
  const config = configFromEnvironment(mode, env);
  if (!config) return { failure: FAILURE.invalid };
  const { identity, path, invalidationPath, localOnly } = config;
  const writing = mode === 'write';
  const previous = mode === 'check-previous';
  const startedAt = now();
  const receipt = writing ? null : validateReceipt(path, identity, startedAt);
  const expected = previous
    ? receipt?.previousDeploymentId
    : writing
      ? identity.previousDeploymentId
      : identity.promotedDeploymentId;
  const result = expected ? { expectedDeploymentId: expected } : {};
  const fail = failure => ({ ...result, failure });
  if (receipt) {
    if (receipt.failure) return { ...result, failure: receipt.failure };
    const invalidation = readInvalidation(invalidationPath, receipt);
    if (invalidation) return { ...result, ...invalidation };
  }
  const alreadyExpired = receipt?.expiresAtMs <= startedAt;
  if (alreadyExpired && mode !== 'check') return fail(FAILURE.expired);
  const localObservation = env.OBSERVED_PRODUCTION_DEPLOYMENT_ID;
  if (localOnly || (previous && localObservation)) {
    const observed =
      mode === 'record-mismatch' ? observedDeploymentId : localObservation;
    if (!matches(DEPLOYMENT_ID, observed)) return fail(FAILURE.invalid);
    const observation = { ...result, observedDeploymentId: observed };
    if (
      observed !== expected &&
      !(mode === 'observe' && observed === receipt.previousDeploymentId)
    ) {
      return invalidate(invalidationPath, receipt, observation);
    }
    if (localOnly) return observation;
  }
  const client = createClient(env.VERCEL_TOKEN);
  const get = resource => providerResource(client, identity.orgId, resource);
  const deployment = alreadyExpired
    ? null
    : await get(`/v13/deployments/${identity.promotedDeploymentId}`);
  const alias = await get(`/v4/aliases/${identity.alias}`);
  const time = now();
  const expired = receipt?.expiresAtMs <= time;
  const exactAlias = alias?.alias === identity.alias;
  if (exactAlias && matches(DEPLOYMENT_ID, alias.deploymentId)) {
    result.observedDeploymentId = alias.deploymentId;
  }
  if (
    !exactAlias ||
    (!matches(PROJECT_ID, alias.projectId) && alias.projectId !== null) ||
    (!result.observedDeploymentId && alias.deploymentId !== null) ||
    (alias.deployment != null && alias.deployment.id !== alias.deploymentId)
  ) {
    return fail(expired ? FAILURE.expired : FAILURE.unverified);
  }
  result.expectedDeploymentId ??= result.observedDeploymentId;
  if (!result.expectedDeploymentId) return fail(FAILURE.unverified);
  if (
    alias.projectId !== identity.projectId ||
    alias.deploymentId !== result.expectedDeploymentId ||
    alias.redirect != null ||
    alias.deletedAt != null
  ) {
    return invalidate(writing ? null : invalidationPath, receipt, result);
  }
  if (expired) return fail(FAILURE.expired);
  const observedConfigGeneration =
    deployment?.meta?.jovieConfigGeneration ?? null;
  if (
    deployment?.id !== identity.promotedDeploymentId ||
    deployment.projectId !== identity.projectId ||
    deployment.target !== identity.environment ||
    deployment.readyState !== 'READY' ||
    deployment.meta?.githubCommitSha !== identity.commitSha ||
    deployment.meta?.jovieInputReceipt !==
      (receipt?.artifactInputDigest ?? identity.artifactInputDigest) ||
    !isGeneration(observedConfigGeneration) ||
    (receipt && receipt.configGeneration !== observedConfigGeneration) ||
    (identity.configGeneration !== undefined &&
      identity.configGeneration !== observedConfigGeneration)
  ) {
    return fail(FAILURE.unverified);
  }
  if (!writing) return result;
  try {
    writeReceipt(path, {
      ...identity,
      previousDeploymentId: result.expectedDeploymentId,
      configGeneration: observedConfigGeneration,
      issuedAtMs: time,
      expiresAtMs: time + LEASE_MS,
    });
  } catch {
    return fail(FAILURE.invalid);
  }
  return result;
}

export function formatLeaseOutputs(result) {
  const { failure, expectedDeploymentId, observedDeploymentId } = result;
  const outputs = Object.values(FAILURE).includes(failure)
    ? [`failure_subtype=${failure}`]
    : [];
  if (matches(DEPLOYMENT_ID, expectedDeploymentId))
    outputs.push(`expected_deployment_id=${expectedDeploymentId}`);
  if (matches(DEPLOYMENT_ID, observedDeploymentId))
    outputs.push(`observed_deployment_id=${observedDeploymentId}`);
  return outputs.join('\n');
}

async function main() {
  const mode = process.argv[2];
  const result = await runAliasLease(mode, {
    observedDeploymentId: process.argv[3],
  }).catch(() => ({ failure: FAILURE.unverified }));
  const outputs = formatLeaseOutputs(result);
  if (process.env.GITHUB_OUTPUT && outputs) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${outputs}\n`);
  }
  const log = result.failure ? console.error : console.log;
  const status = result.failure ? 'failed' : `${mode} passed`;
  log(`Production alias lease ${status}: ${outputs.replaceAll('\n', ' ')}`);
  if (result.invalidationWriteFailed) {
    console.error('Production alias lease could not persist the invalidation.');
  }
  if (result.failure) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error('Production alias lease could not record its result.');
    process.exitCode = 1;
  });
}
