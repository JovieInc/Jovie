import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  assessRollbackDestination,
  createDestinationInspector,
  NEON_LEAK_ROTATION_CUTOFF as cutoff,
} from './rollback-rotation-veto.mjs';

const sha = 'a'.repeat(40);
const generation = 'v1796850600000';
const env = {
  JOVIE_API_STATE: 'memory',
  PREVIOUS_PRODUCTION_DEPLOYMENT_ID: 'dpl_Previous',
  CURRENT_PRODUCTION_DEPLOYMENT_ID: 'dpl_Failed',
  VERCEL_PROJECT_ID: 'prj_Jovie',
  VERCEL_ORG_ID: 'team_Fixture',
  VERCEL_TOKEN: 'fixture',
  AUTHORIZED_PREDECESSOR_SHA: sha,
  PRODUCTION_CONFIG_STATE: JSON.stringify({ generation, mode: 'ready' }),
};
const previous = {
  id: env.PREVIOUS_PRODUCTION_DEPLOYMENT_ID,
  projectId: env.VERCEL_PROJECT_ID,
  target: 'production',
  createdAt: cutoff - 1,
  meta: { githubCommitSha: sha },
};

test('legacy rollback never selects an old or unknown-age predecessor', async () => {
  for (const createdAt of [
    cutoff - 1,
    undefined,
    String(cutoff),
    Date.now() + 600_000,
  ]) {
    const record = await assessRollbackDestination(env, async id => {
      assert.equal(id, previous.id);
      return { ...previous, createdAt };
    });
    assert.ok(record);
    assert.equal(
      record.reason,
      createdAt === cutoff - 1
        ? 'destination_before_rotation'
        : 'destination_age_unproven'
    );
  }
  assert.equal(
    await assessRollbackDestination(env, async () => ({
      ...previous,
      createdAt: cutoff,
    })),
    null
  );
  for (const wrong of [
    { id: 'dpl_OtherSameSha' },
    { projectId: 'prj_Other' },
    { target: 'preview' },
  ]) {
    const result = await assessRollbackDestination(env, async () => ({
      ...previous,
      ...wrong,
      createdAt: cutoff,
    }));
    assert.equal(result.action, 'hold');
    assert.equal(result.sourceSha, null);
  }
});

test('rebuild fingerprints remain stable across failed deployments, while unproven SHA or generation holds', async () => {
  for (const overrides of [
    {},
    {
      PRODUCTION_CONFIG_STATE: JSON.stringify({ generation, mode: 'rotating' }),
    },
    { AUTHORIZED_PREDECESSOR_SHA: 'b'.repeat(40) },
  ]) {
    const config = { ...env, ...overrides };
    const left = await assessRollbackDestination(config, async () => previous);
    const right = await assessRollbackDestination(
      {
        ...config,
        CURRENT_PRODUCTION_DEPLOYMENT_ID: 'dpl_FailedAgain',
      },
      async () => previous
    );
    assert.equal(left.fingerprint, right.fingerprint);
    assert.equal(
      left.action,
      Object.keys(overrides).length ? 'hold' : 'rebuild'
    );
  }
});

test('provider lookup is a single project-bound read with no redirect or mutation', async () => {
  const requests = [];
  const inspect = createDestinationInspector(env, async (url, options) => {
    requests.push([url.href, options.method, options.redirect]);
    assert.equal(options.headers.get('authorization'), 'Bearer fixture');
    return Response.json(previous);
  });
  assert.equal(
    (await assessRollbackDestination(env, inspect)).action,
    'rebuild'
  );
  assert.deepEqual(requests, [
    [
      'https://api.vercel.com/v13/deployments/dpl_Previous?teamId=team_Fixture',
      'GET',
      'error',
    ],
  ]);
});

test('workflow checks the immutable age before canonical ownership or mutation and uses one fingerprint for request and incident', () => {
  const source = readFileSync(
    new URL('../workflows/production-release.yml', import.meta.url),
    'utf8'
  );
  const job = source
    .split('\n  rollback-production:')[1]
    .split('\n  remediation-vercel-deploy:')[0];
  const guard = job.indexOf(
    'node promotion-gate-tooling/.github/scripts/rollback-rotation-veto.mjs'
  );
  assert.ok(guard > 0 && guard < job.indexOf('vercel inspect jov.ie'));
  assert.ok(
    guard < job.indexOf('vercel rollback "$PREVIOUS_PRODUCTION_DEPLOYMENT_ID"')
  );
  assert.equal(
    job.match(
      /run: node promotion-gate-tooling\/scripts\/remediation-signal-intake\.mjs/g
    )?.length,
    1
  );
  assert.match(
    job,
    /name: production-rebuild-request-\$\{\{ steps.rollback.outputs.rotation_veto_fingerprint \}\}/
  );
  assert.match(
    job,
    /REMEDIATION_FINGERPRINT: production-rollback-cutoff-\$\{\{ steps.rollback.outputs.rotation_veto_fingerprint \}\}/
  );
  assert.doesNotMatch(job, /PRODUCTION_ALIAS_LEASE_ENFORCE|workflow_dispatch/);
});
