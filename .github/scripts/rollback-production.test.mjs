import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MemoryLedgerStore } from '../../packages/api-client/store.ts';
import {
  approvedGeneration,
  createRollbackOps,
  guardRollback,
} from './rollback-production.mjs';

const previousId = 'dpl_Previous';
const failedId = 'dpl_Failed';
const projectId = 'prj_Jovie';
const sha = 'a'.repeat(40);
const generation = 'v1796850600000';
const laterGeneration = 'v1796850600001';
const cutoff = Date.parse('2026-12-09T21:10:00Z');
const origin = 'https://jovie-candidate-jovie.vercel.app';
const config = {
  enforce: 'true',
  runAttempt: '1',
  initialLeaseOutcome: 'success',
  currentId: failedId,
  previousId,
  previousSha: sha,
  authorizedSha: sha,
  generation,
  projectId,
};
const previous = {
  id: previousId,
  url: new URL(origin).hostname,
  projectId,
  target: 'production',
  readyState: 'READY',
  createdAt: cutoff,
  meta: { githubCommitSha: sha, jovieConfigGeneration: generation },
};

function fakeOps(overrides = {}) {
  const calls = [];
  const implementation = {
    inspect: async () => previous,
    probeDestination: async () => true,
    ownsAlias: async () => true,
    rollback: async () => undefined,
    reconcile: async () => true,
    ...overrides,
  };
  const ops = Object.fromEntries(
    Object.entries(implementation).map(([name, fn]) => [
      name,
      async (...args) => {
        calls.push([name, ...args]);
        return fn(...args);
      },
    ])
  );
  return { calls, ops };
}

test('only exact flag-on and first attempts can reach an operation', async () => {
  const { calls, ops } = fakeOps();
  for (const enforce of ['', 'false', 'TRUE', undefined]) {
    assert.deepEqual(await guardRollback({ ...config, enforce }, ops), {
      outcome: 'disabled',
    });
  }
  assert.deepEqual(await guardRollback({ ...config, runAttempt: '2' }, ops), {
    outcome: 'rerun_held',
  });
  assert.deepEqual(calls, []);
});

test('rejects a deployment even one millisecond before the rotation; unknown and implausible times also fail closed', async t => {
  const now = cutoff + 1_000;
  t.mock.timers.enable({ apis: ['Date'], now });
  for (const createdAt of [
    cutoff - 1,
    undefined,
    '2026-12-09T21:11:00Z',
    now + 600_000,
  ]) {
    const { calls, ops } = fakeOps({
      inspect: async () => ({ ...previous, createdAt }),
    });
    const result = await guardRollback(config, ops);
    assert.equal(
      result.request.reason,
      'destination_before_rotation_or_age_unknown'
    );
    assert.equal(result.request.action, 'rebuild');
    assert.deepEqual(calls, [['inspect', previousId]]);
  }
});

test('requires the recorded predecessor deployment ID, full matching SHA, project, environment, state and trusted hostname', async () => {
  for (const [patch, reason] of [
    [{ id: 'dpl_SameShaOtherId' }, 'destination_identity_unproven'],
    [{ gitSource: { sha: 'b'.repeat(40) } }, 'destination_identity_unproven'],
    [{ projectId: 'prj_Wrong' }, 'destination_identity_unproven'],
    [{ target: 'preview' }, 'destination_identity_unproven'],
    [{ readyState: 'BUILDING' }, 'destination_identity_unproven'],
    [
      { url: 'jovie-candidate-attacker.vercel.app' },
      'destination_origin_untrusted',
    ],
    [{ url: `${previous.url}/unexpected` }, 'destination_origin_untrusted'],
  ]) {
    const { calls, ops } = fakeOps({
      inspect: async () => ({ ...previous, ...patch }),
    });
    assert.equal((await guardRollback(config, ops)).request.reason, reason);
    assert.deepEqual(calls, [['inspect', previousId]]);
  }
});

test('an absent approved generation holds; a different deployment generation routes a rebuild using the approved generation', async () => {
  const { calls, ops } = fakeOps();
  const unknown = await guardRollback({ ...config, generation: '' }, ops);
  assert.equal(unknown.request.action, 'hold');
  assert.equal(unknown.request.configGeneration, null);
  assert.equal(
    unknown.request.reason,
    'destination_config_generation_unproven'
  );
  const changed = await guardRollback(
    { ...config, generation: laterGeneration },
    ops
  );
  assert.equal(changed.request.action, 'rebuild');
  assert.equal(changed.request.configGeneration, laterGeneration);
  assert.equal(
    changed.request.reason,
    'destination_config_generation_unproven'
  );
  assert.deepEqual(calls, [
    ['inspect', previousId],
    ['inspect', previousId],
  ]);
});

test('a config generation is approved only by a well-formed ready authority state', () => {
  assert.equal(
    approvedGeneration(JSON.stringify({ generation, mode: 'ready' })),
    generation
  );
  for (const raw of [
    undefined,
    '{',
    'null',
    JSON.stringify({ generation }),
    JSON.stringify({ generation, mode: 'rotating' }),
    JSON.stringify({ generation, mode: 'revoked' }),
    JSON.stringify({ generation: 'a'.repeat(64), mode: 'ready' }),
  ]) {
    assert.equal(approvedGeneration(raw), null);
  }
});

test('invalid predecessor provenance holds instead of guessing a rebuild SHA', async () => {
  const { calls, ops } = fakeOps();
  const result = await guardRollback(
    { ...config, authorizedSha: 'b'.repeat(40) },
    ops
  );
  assert.equal(result.request.action, 'hold');
  assert.equal(result.request.sourceSha, null);
  assert.equal(result.request.reason, 'predecessor_identity_unproven');
  assert.deepEqual(calls, []);
});

test('READY-but-503 and expired response cannot move traffic; equivalent recovery records have one fingerprint', async () => {
  const timeout = fakeOps({
    probeDestination: async () => {
      throw new Error('timeout');
    },
  });
  const failedHealth = fakeOps({ probeDestination: async () => false });
  const otherAttempt = 'dpl_DifferentFailed';
  const left = await guardRollback(config, timeout.ops);
  const right = await guardRollback(
    { ...config, currentId: otherAttempt },
    failedHealth.ops
  );
  assert.equal(left.request.fingerprint, right.request.fingerprint);
  assert.equal(left.request.reason, 'destination_runtime_unhealthy');
  assert.equal(left.request.sourceSha, sha);
  assert.equal(left.request.configGeneration, generation);
  assert.notEqual(
    left.request.fingerprint,
    (
      await guardRollback(
        { ...config, generation: laterGeneration },
        failedHealth.ops
      )
    ).request.fingerprint
  );
  const readCalls = [
    ['inspect', previousId],
    ['probeDestination', origin, sha, previousId],
  ];
  assert.deepEqual(timeout.calls, readCalls);
  assert.deepEqual(failedHealth.calls.slice(0, 2), readCalls);
});

test('initial lease failure never probes; ownership lost after health blocks the write', async () => {
  const { calls, ops } = fakeOps({ ownsAlias: async () => false });
  const initial = await guardRollback(
    { ...config, initialLeaseOutcome: 'failure' },
    ops
  );
  assert.equal(initial.request.reason, 'canonical_ownership_unproven');
  assert.equal(initial.aliasRecheck, undefined);
  assert.deepEqual(calls, []);
  const late = await guardRollback(config, ops);
  assert.equal(late.request.reason, 'canonical_ownership_unproven');
  assert.equal(late.aliasRecheck, true);
  assert.equal(late.request.fingerprint, initial.request.fingerprint);
  assert.deepEqual(calls, [
    ['inspect', previousId],
    ['probeDestination', origin, sha, previousId],
    ['ownsAlias'],
  ]);
});

test('rollback succeeds once, then verifies exact canonical identity and runtime', async () => {
  const { calls, ops } = fakeOps();
  assert.deepEqual(await guardRollback(config, ops), {
    outcome: 'rolled_back',
  });
  assert.deepEqual(calls, [
    ['inspect', previousId],
    ['probeDestination', origin, sha, previousId],
    ['ownsAlias'],
    ['rollback', previousId],
    ['reconcile', previousId, sha],
  ]);
});

test('ambiguous mutation response only triggers read reconciliation, never another mutation or rebuild', async () => {
  for (const reconcile of [false, true]) {
    const { calls, ops } = fakeOps({
      rollback: async () => {
        throw new Error('transport failure');
      },
      reconcile: async () => reconcile,
    });
    assert.deepEqual(await guardRollback(config, ops), {
      outcome: reconcile ? 'rolled_back' : 'rollback_unconfirmed',
    });
    assert.deepEqual(calls.slice(-2), [
      ['rollback', previousId],
      ['reconcile', previousId, sha],
    ]);
    assert.equal(calls.filter(([name]) => name === 'rollback').length, 1);
  }
});

test('provider rollback POST has no redirect, fallback endpoint, retries or follow-up mutation', async () => {
  const requests = [];
  const ops = createRollbackOps(
    {
      VERCEL_TOKEN: 'fixture',
      VERCEL_ORG_ID: 'team_Fixture',
      VERCEL_PROJECT_ID: projectId,
    },
    async (url, options) => {
      requests.push([url.href, options.method, options.redirect]);
      throw new Error('ambiguous');
    },
    new MemoryLedgerStore()
  );
  await assert.rejects(ops.rollback(previousId), /transient after 1 attempt/);
  assert.deepEqual(requests, [
    [
      `https://api.vercel.com/v9/projects/${projectId}/rollback/${previousId}?teamId=team_Fixture`,
      'POST',
      'manual',
    ],
  ]);
});

test('the retired standalone command fails without reaching the guarded rollback path', () => {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./rollback-production.mjs', import.meta.url)),
      'check-rotation-cutoff',
    ],
    { env: {}, encoding: 'utf8' }
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no retry was attempted/);
});

function jsonResponse(url, body, options = {}) {
  const response = Response.json(body, options);
  Object.defineProperty(response, 'url', { value: url.href });
  return response;
}

test('deployed runtime must identify the predecessor ID, even with the exact same SHA', async () => {
  for (const runtimeId of ['dpl_SameShaOtherId', previousId]) {
    const requests = [];
    const ops = createRollbackOps(
      { VERCEL_AUTOMATION_BYPASS_SECRET: 'fixture' },
      async (url, options) => {
        requests.push([url, options.headers]);
        if (requests.length === 1) {
          return jsonResponse(
            url,
            {},
            {
              headers: {
                'Set-Cookie': 'bypass=fixture; Path=/; Secure; HttpOnly',
              },
            }
          );
        }
        if (url.pathname === '/api/health/build-info') {
          return jsonResponse(url, {
            commitSha: sha,
            deploymentId: runtimeId,
            buildId: 'fixture',
            environment: 'production',
          });
        }
        return jsonResponse(url, { healthy: false }, { status: 503 });
      }
    );
    if (runtimeId === previousId) {
      await assert.rejects(
        ops.probeDestination(origin, sha, previousId),
        /HTTP 503/
      );
      const [healthUrl, headers] = requests[2];
      assert.equal(healthUrl.pathname, '/api/health/deploy');
      assert.ok(healthUrl.searchParams.get('_cb'));
      assert.match(headers['Cache-Control'], /no-store/);
    } else {
      assert.equal(await ops.probeDestination(origin, sha, previousId), false);
    }
    assert.equal(requests.length, runtimeId === previousId ? 3 : 2);
    assert.ok(requests.every(([url]) => url.origin === origin));
    assert.equal(requests[0][1]['x-vercel-protection-bypass'], 'fixture');
    assert.equal(requests[1][1]['x-vercel-protection-bypass'], undefined);
  }
});

test('even a same-origin redirect is refused and no credential is forwarded', async () => {
  const requests = [];
  const ops = createRollbackOps(
    { VERCEL_AUTOMATION_BYPASS_SECRET: 'fixture' },
    async (url, options) => {
      requests.push([url.origin, options.redirect]);
      return jsonResponse(
        url,
        {},
        {
          status: 307,
          headers: { Location: `${origin}/elsewhere` },
        }
      );
    }
  );
  await assert.rejects(
    ops.probeDestination(origin, sha, previousId),
    /must not redirect/
  );
  assert.deepEqual(requests, [[origin, 'manual']]);
});

test('canonical reconciliation verifies provider ownership before and after a fresh DB check', async () => {
  const requests = [];
  const ops = createRollbackOps(
    {
      VERCEL_TOKEN: 'fixture',
      VERCEL_ORG_ID: 'team_Fixture',
      VERCEL_PROJECT_ID: projectId,
    },
    async (url, options) => {
      requests.push(url.pathname);
      if (url.origin === 'https://api.vercel.com') {
        assert.equal(options.headers.get('Authorization'), 'Bearer fixture');
        assert.equal(url.searchParams.get('teamId'), 'team_Fixture');
        assert.match(options.headers.get('Cache-Control'), /no-store/);
        return jsonResponse(url, previous);
      }
      assert.equal(url.origin, 'https://jov.ie');
      assert.ok(url.searchParams.get('rollback'));
      assert.match(options.headers['Cache-Control'], /no-store/);
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.headers['x-vercel-protection-bypass'], undefined);
      if (url.pathname === '/api/health/build-info') {
        return jsonResponse(url, {
          deploymentId: previousId,
          commitSha: sha,
          environment: 'production',
        });
      }
      return jsonResponse(url, { healthy: true });
    },
    new MemoryLedgerStore()
  );
  assert.equal(await ops.reconcile(previousId, sha), true);
  assert.deepEqual(requests, [
    '/v13/deployments/jov.ie',
    '/api/health/build-info',
    '/api/health/deploy',
    '/v13/deployments/jov.ie',
  ]);
});

test('exact provider GET retries one transient and never caches a deployment', async () => {
  const requests = [];
  const ops = createRollbackOps(
    {
      VERCEL_TOKEN: 'fixture',
      VERCEL_ORG_ID: 'team_Fixture',
      VERCEL_PROJECT_ID: projectId,
    },
    async (url, options) => {
      requests.push({ path: url.pathname, method: options.method });
      assert.equal(url.origin, 'https://api.vercel.com');
      assert.equal(url.searchParams.get('teamId'), 'team_Fixture');
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers.get('Authorization'), 'Bearer fixture');
      assert.equal(options.headers.get('If-None-Match'), null);
      return requests.length === 1
        ? jsonResponse(url, {}, { status: 503 })
        : jsonResponse(url, previous);
    },
    new MemoryLedgerStore()
  );
  assert.deepEqual(await ops.inspect(previousId), previous);
  assert.deepEqual(await ops.inspect(previousId), previous);
  assert.equal(await ops.inspect('dpl_abc/../elsewhere'), null);
  assert.deepEqual(
    requests,
    Array.from({ length: 3 }, () => ({
      path: `/v13/deployments/${previousId}`,
      method: 'GET',
    }))
  );
});

test('rollback POST uses one request even when throttled, redirected, rejected or uncertain', async () => {
  for (const status of [200, 307, 429, 503, null]) {
    const requests = [];
    const ops = createRollbackOps(
      {
        VERCEL_TOKEN: 'fixture',
        VERCEL_ORG_ID: 'team_Fixture',
        VERCEL_PROJECT_ID: projectId,
      },
      async (url, options) => {
        requests.push({ path: url.pathname, method: options.method });
        assert.equal(url.origin, 'https://api.vercel.com');
        assert.equal(url.searchParams.get('teamId'), 'team_Fixture');
        assert.equal(options.redirect, 'manual');
        assert.equal(options.headers.get('Authorization'), 'Bearer fixture');
        assert.equal(options.body, '{}');
        if (!status) throw new Error('fixture response lost after POST');
        return jsonResponse(
          url,
          {},
          {
            status,
            headers:
              status === 307 ? { Location: 'https://elsewhere.test/' } : {},
          }
        );
      },
      new MemoryLedgerStore()
    );
    if (status === 200) await ops.rollback(previousId);
    else await assert.rejects(ops.rollback(previousId));
    assert.deepEqual(requests, [
      {
        path: `/v9/projects/${projectId}/rollback/${previousId}`,
        method: 'POST',
      },
    ]);
  }
});
