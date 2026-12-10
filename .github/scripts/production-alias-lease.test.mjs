import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  formatLeaseOutputs,
  runAliasLease,
} from './production-alias-lease.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'production-alias-lease-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'lease.json');
  const invalidationPath = join(dir, 'production-alias-observed-invalid.json');
  const env = {
    EXPECTED_COMMIT_SHA: 'a'.repeat(40),
    EXPECTED_PRODUCTION_DEPLOYMENT_ID: 'dpl_promoted',
    PREVIOUS_PRODUCTION_DEPLOYMENT_ID: 'dpl_previous',
    PRODUCTION_ALIAS_INPUT_DIGEST: 'b'.repeat(64),
    PRODUCTION_ALIAS_LEASE_PATH: path,
    GITHUB_RUN_ID: '12345678',
    GITHUB_RUN_ATTEMPT: '2',
    VERCEL_PROJECT_ID: 'prj_jovie',
    VERCEL_ORG_ID: 'team_jovie',
    VERCEL_TOKEN: 'synthetic-token-not-for-logs',
    RUNNER_TEMP: dir,
  };
  const deployment = {
    id: env.EXPECTED_PRODUCTION_DEPLOYMENT_ID,
    projectId: env.VERCEL_PROJECT_ID,
    target: 'production',
    readyState: 'READY',
    meta: {
      githubCommitSha: env.EXPECTED_COMMIT_SHA,
      jovieInputReceipt: env.PRODUCTION_ALIAS_INPUT_DIGEST,
    },
  };
  const alias = {
    alias: 'jov.ie',
    projectId: env.VERCEL_PROJECT_ID,
    deploymentId: env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID,
  };
  const calls = [];
  let now = 1_800_000_000_000;
  const createClient = () => ({
    async request(options) {
      calls.push(options);
      const url = new URL(options.url);
      assert.equal(url.origin, 'https://api.vercel.com');
      assert.equal(url.searchParams.get('teamId'), env.VERCEL_ORG_ID);
      assert.equal(options.priority, 'deploy');
      assert.equal(options.conditional, false);
      if (url.pathname === `/v13/deployments/${deployment.id}`) {
        return { status: 200, json: () => deployment };
      }
      assert.equal(url.pathname, '/v4/aliases/jov.ie');
      return { status: 200, json: () => alias };
    },
  });
  const run = (mode, options) =>
    runAliasLease(mode, { env, now: () => now, createClient, ...options });
  async function promote() {
    const result = await run('write');
    assert.equal(result.failure, undefined);
    alias.deploymentId = env.EXPECTED_PRODUCTION_DEPLOYMENT_ID;
  }
  return {
    alias,
    calls,
    deployment,
    env,
    invalidationPath,
    path,
    promote,
    run,
    setNow: value => {
      now = value;
    },
  };
}

test('write atomically binds predecessor, release identity, run and expiry; check verifies the promoted alias', async t => {
  const f = fixture(t);
  assert.deepEqual(await f.run('write'), {
    expectedDeploymentId: 'dpl_previous',
    observedDeploymentId: 'dpl_previous',
  });
  const receipt = JSON.parse(readFileSync(f.path, 'utf8'));
  assert.deepEqual(receipt, {
    schema: 'jovie-production-alias-lease/v1',
    alias: 'jov.ie',
    projectId: 'prj_jovie',
    orgId: 'team_jovie',
    environment: 'production',
    commitSha: 'a'.repeat(40),
    configGeneration: null,
    artifactInputDigest: 'b'.repeat(64),
    promotedDeploymentId: 'dpl_promoted',
    previousDeploymentId: 'dpl_previous',
    runId: '12345678',
    runAttempt: '2',
    issuedAtMs: 1_800_000_000_000,
    expiresAtMs: 1_800_007_200_000,
  });
  assert.equal(statSync(f.path).mode & 0o777, 0o600);
  f.alias.deploymentId = 'dpl_promoted';
  assert.deepEqual(await f.run('check'), {
    expectedDeploymentId: 'dpl_promoted',
    observedDeploymentId: 'dpl_promoted',
  });
});

test('downstream source run and attempt are paired; optional keys are compared if supplied', async t => {
  const f = fixture(t);
  f.deployment.meta.jovieConfigGeneration = 'v1800000000000';
  await f.promote();
  assert.equal(
    JSON.parse(readFileSync(f.path, 'utf8')).configGeneration,
    'v1800000000000'
  );
  const env = {
    ...f.env,
    GITHUB_RUN_ID: '23456789',
    GITHUB_RUN_ATTEMPT: '1',
    PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ID: f.env.GITHUB_RUN_ID,
    PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ATTEMPT: f.env.GITHUB_RUN_ATTEMPT,
  };
  delete env.PRODUCTION_CONFIG_GENERATION;
  delete env.PRODUCTION_ALIAS_INPUT_DIGEST;
  delete env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID;
  assert.equal((await f.run('check', { env })).failure, undefined);
  for (const override of [
    { PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ATTEMPT: undefined },
    { PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ATTEMPT: '3' },
    { PRODUCTION_ALIAS_LEASE_SOURCE_RUN_ID: '23456789' },
    { PREVIOUS_PRODUCTION_DEPLOYMENT_ID: 'dpl_elsewhere' },
    { PRODUCTION_ALIAS_INPUT_DIGEST: 'c'.repeat(64) },
    { PRODUCTION_CONFIG_GENERATION: 'v1800000000001' },
    { EXPECTED_COMMIT_SHA: 'c'.repeat(40) },
    { EXPECTED_PRODUCTION_DEPLOYMENT_ID: 'dpl_elsewhere' },
    { VERCEL_PROJECT_ID: 'prj_elsewhere' },
    { VERCEL_ORG_ID: 'team_elsewhere' },
    { PRODUCTION_DOMAIN: 'elsewhere.test' },
  ]) {
    assert.equal(
      (await f.run('check', { env: { ...env, ...override } })).failure,
      'production_alias_lease_invalid'
    );
  }
  assert.equal(f.calls.length, 4);
});

test('missing, malformed and future-dated receipts never contact Vercel', async t => {
  const f = fixture(t);
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_invalid'
  );
  await f.promote();
  const original = readFileSync(f.path, 'utf8');
  const receipt = JSON.parse(original);
  for (const raw of [
    '{}',
    '{bad json}',
    JSON.stringify({ ...receipt, environment: 'preview' }),
    JSON.stringify({ ...receipt, artifactInputDigest: 'not-a-digest' }),
    JSON.stringify({ ...receipt, expiresAtMs: receipt.expiresAtMs + 1 }),
  ]) {
    writeFileSync(f.path, raw);
    assert.equal(
      (await f.run('check')).failure,
      'production_alias_lease_invalid'
    );
  }
  writeFileSync(f.path, original);
  f.setNow(receipt.issuedAtMs - 1);
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_invalid'
  );
  assert.equal(f.calls.length, 2);
});

test('an expired check cannot certify the alias but still detects same-SHA drift', async t => {
  const f = fixture(t);
  await f.promote();
  f.setNow(JSON.parse(readFileSync(f.path, 'utf8')).expiresAtMs);
  assert.equal(
    (await f.run('check-previous')).failure,
    'production_alias_lease_expired'
  );
  assert.equal(f.calls.length, 2);
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_expired'
  );
  f.alias.deploymentId = 'dpl_sameShaReplacement';
  const result = await f.run('check');
  assert.deepEqual(result, {
    expectedDeploymentId: 'dpl_promoted',
    observedDeploymentId: 'dpl_sameShaReplacement',
    failure: 'external_alias_mutation',
  });
  assert.equal(f.calls.length, 4);
  f.alias.deploymentId = 'dpl_promoted';
  assert.deepEqual(await f.run('check'), result);
  assert.equal(f.calls.length, 4);
});

test('an expired check reports a provider-confirmed alias tombstone', async t => {
  const f = fixture(t);
  await f.promote();
  f.setNow(JSON.parse(readFileSync(f.path, 'utf8')).expiresAtMs);
  f.alias.deploymentId = null;
  f.alias.deletedAt = 1_800_007_200_000;
  const result = await f.run('check');
  assert.equal(result.failure, 'external_alias_mutation');
  assert.equal(
    JSON.parse(readFileSync(f.invalidationPath, 'utf8')).observedDeploymentId,
    null
  );
});

test('a same-SHA alias move gets a distinct verdict and remains invalid after alias reverts', async t => {
  const f = fixture(t);
  await f.promote();
  f.alias.deploymentId = 'dpl_outofband';
  const result = await f.run('check');
  assert.equal(
    formatLeaseOutputs(result),
    'failure_subtype=external_alias_mutation\nexpected_deployment_id=dpl_promoted\nobserved_deployment_id=dpl_outofband'
  );
  const evidence = JSON.parse(readFileSync(f.invalidationPath, 'utf8'));
  assert.equal(evidence.expectedDeploymentId, 'dpl_promoted');
  assert.equal(evidence.observedDeploymentId, 'dpl_outofband');
  f.alias.deploymentId = 'dpl_promoted';
  assert.deepEqual(await f.run('check'), result);
  assert.equal(f.calls.length, 4);
});

test('record-mismatch keeps a transient verifier observation without another provider call', async t => {
  const f = fixture(t);
  await f.promote();
  const result = await f.run('record-mismatch', {
    observedDeploymentId: 'dpl_transient',
  });
  assert.equal(result.failure, 'external_alias_mutation');
  assert.deepEqual(await f.run('check'), result);
  assert.equal(f.calls.length, 2);
});

test('rollout observe ignores both authorized IDs and persists a third ID without another lookup', async t => {
  const f = fixture(t);
  await f.promote();
  for (const id of ['dpl_previous', 'dpl_promoted']) {
    f.env.OBSERVED_PRODUCTION_DEPLOYMENT_ID = id;
    assert.equal((await f.run('observe')).failure, undefined);
  }
  delete f.env.VERCEL_TOKEN;
  f.env.OBSERVED_PRODUCTION_DEPLOYMENT_ID = 'dpl_third';
  assert.deepEqual(await f.run('observe'), {
    expectedDeploymentId: 'dpl_promoted',
    observedDeploymentId: 'dpl_third',
    failure: 'external_alias_mutation',
  });
  assert.equal(f.calls.length, 2);
  assert.equal(
    JSON.parse(readFileSync(f.invalidationPath, 'utf8')).observedDeploymentId,
    'dpl_third'
  );
});

test('provider failures and malformed or contradictory response identities fail closed', async t => {
  const f = fixture(t);
  await f.promote();
  for (const status of [302, 401, 404, 429, 503]) {
    const createClient = () => ({
      request: async () => ({
        status,
        json: () => assert.fail('non-200 body'),
      }),
    });
    assert.equal(
      (await f.run('check', { createClient })).failure,
      'production_alias_lease_unverified'
    );
  }
  const errorClient = () => ({
    request: async () => {
      throw new Error('synthetic-token-not-for-logs');
    },
  });
  const result = await f.run('check', { createClient: errorClient });
  assert.equal(result.failure, 'production_alias_lease_unverified');
  assert.doesNotMatch(formatLeaseOutputs(result), /synthetic-token/);
  f.alias.deploymentId = 'dpl_wrong\n::error::synthetic-token';
  const malformed = await f.run('check');
  assert.equal(malformed.failure, 'production_alias_lease_unverified');
  assert.doesNotMatch(formatLeaseOutputs(malformed), /error::|token/);
  f.alias.deploymentId = 'dpl_promoted';
  f.deployment.meta.jovieInputReceipt = 'c'.repeat(64);
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_unverified'
  );
  f.deployment.meta.jovieInputReceipt = f.env.PRODUCTION_ALIAS_INPUT_DIGEST;
  f.deployment.meta.jovieConfigGeneration = 'v1800000000000';
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_unverified'
  );
  delete f.deployment.meta.jovieConfigGeneration;
  f.deployment.target = 'preview';
  assert.equal(
    (await f.run('check')).failure,
    'production_alias_lease_unverified'
  );
});

test('write blocks if the provider alias already moved and leaves no receipt', async t => {
  const f = fixture(t);
  f.alias.deploymentId = 'dpl_outofband';
  assert.deepEqual(await f.run('write'), {
    expectedDeploymentId: 'dpl_previous',
    observedDeploymentId: 'dpl_outofband',
    failure: 'external_alias_mutation',
  });
  assert.throws(() => readFileSync(f.path), { code: 'ENOENT' });
});

test('write can capture the provider predecessor and check-previous rejects a prior conflicting observation', async t => {
  const f = fixture(t);
  delete f.env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID;
  assert.equal((await f.run('write')).expectedDeploymentId, 'dpl_previous');
  assert.equal(
    JSON.parse(readFileSync(f.path, 'utf8')).previousDeploymentId,
    'dpl_previous'
  );
  assert.equal((await f.run('check-previous')).failure, undefined);
  f.env.OBSERVED_PRODUCTION_DEPLOYMENT_ID = 'dpl_outofband';
  const result = await f.run('check-previous');
  assert.deepEqual(result, {
    expectedDeploymentId: 'dpl_previous',
    observedDeploymentId: 'dpl_outofband',
    failure: 'external_alias_mutation',
  });
  assert.equal(f.calls.length, 4);
  f.alias.deploymentId = 'dpl_promoted';
  assert.deepEqual(await f.run('check'), result);
  assert.equal(f.calls.length, 4);
});

test('check-previous compares the live alias even if the earlier observation agreed', async t => {
  const f = fixture(t);
  assert.equal((await f.run('write')).failure, undefined);
  f.env.OBSERVED_PRODUCTION_DEPLOYMENT_ID = 'dpl_previous';
  f.alias.deploymentId = 'dpl_outofband';
  assert.deepEqual(await f.run('check-previous'), {
    expectedDeploymentId: 'dpl_previous',
    observedDeploymentId: 'dpl_outofband',
    failure: 'external_alias_mutation',
  });
  assert.equal(f.calls.length, 4);
});
