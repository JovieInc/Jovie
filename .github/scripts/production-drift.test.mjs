import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  blockerReceipt,
  classifyFailure,
  observeDrift,
  planDrift,
} from './production-drift.mjs';

test('blocker receipt fingerprints stage, opaque config generation, and gate', () => {
  const run = {
    id: 123,
    run_attempt: 2,
    workflow: 'staging-controller.yml',
    generation: 'a'.repeat(40),
  };
  const failure = {
    cause: 'staging-gate',
    test: 'tests/a.spec.ts:4',
    detail: 'exact annotation',
  };
  const first = blockerReceipt({ run, failure, owner: 'release-owner' });
  const repeated = blockerReceipt({ run, failure, owner: 'release-owner' });
  assert.equal(first.fingerprint, repeated.fingerprint);
  assert.equal(first.stage, run.workflow);
  assert.equal(first.configGeneration, 'unknown');
  assert.equal(first.gate, 'tests/a.spec.ts');
  assert.equal(first.owner, 'release-owner');
  assert.equal(first.evidence.detail, 'exact annotation');
  assert.equal(
    first.fingerprint,
    blockerReceipt({ run, failure: { ...failure, cause: 'build-failure' } })
      .fingerprint
  );
});

const scenarios = [
  [
    'production-controller.yml',
    'failure',
    'Authorize exact main CI evidence',
    'Production holds: Storybook Surface Matrix (combined) failed in the merge queue for the generation.',
    'merge-queue-check-hold',
    'file-repair',
  ],
  [
    'staging-controller.yml',
    'failure',
    'Golden Path walk on staging',
    'PLAYWRIGHT_ARTIFACT_SECRET_EXPOSURE: categories=inspection-error:1; file-classes=unknown:1',
    'transient-infrastructure',
    'rerun-job',
  ],
  [
    'staging-controller.yml',
    'failure',
    'Golden Path walk on staging',
    'PLAYWRIGHT_ARTIFACT_SECRET_EXPOSURE: categories=inspection-error:1,secret:1; file-classes=unknown:1',
    'staging-gate',
    'file-repair',
  ],
  [
    'production-controller.yml',
    'skipped',
    null,
    null,
    'controller-skip',
    'file-repair',
  ],
  [
    'production-controller.yml',
    'failure',
    'Build production',
    'Build failed in release verification.',
    'build-failure',
    'file-repair',
  ],
  [
    'staging-controller.yml',
    'failure',
    'Golden Path walk on staging',
    'Failed: tests/e2e/signup.spec.ts:78:10',
    'staging-gate',
    'file-repair',
    'tests/e2e/signup.spec.ts:78:10',
  ],
];

for (const [
  workflow,
  conclusion,
  name,
  message,
  cause,
  action,
  failingTest,
] of scenarios) {
  test(`${cause}: ${message ?? conclusion}`, () => {
    const run = { workflow, conclusion, run_attempt: 1 };
    const failure = classifyFailure(
      run,
      name ? [{ id: 123, name, errors: [message] }] : []
    );
    assert.equal(failure.cause, cause);
    assert.equal(failure.test, failingTest);
    assert.equal(
      planDrift({ commits: 1, ageSeconds: 2701, generations: 1, run, failure })
        .action,
      action
    );
    assert.equal(
      planDrift({ commits: 2, ageSeconds: 60, generations: 2, run, failure })
        .action,
      action
    );
    assert.equal(
      planDrift({ commits: 1, ageSeconds: 2700, generations: 1, run, failure })
        .action,
      'observe'
    );
    assert.equal(planDrift({ commits: 0 }).action, 'promotion');
    assert.equal(
      planDrift({ commits: 1, ageSeconds: 7200, generations: 1, run, failure })
        .alert,
      true
    );
    assert.equal(
      planDrift({
        commits: 2,
        ageSeconds: 2701,
        generations: 2,
        run: { ...run, run_attempt: 2 },
        failure,
      }).action,
      'file-repair'
    );
  });
}

test('production admits the sealed queue aggregate without a separate advisory hold', () => {
  const controller = readFileSync(
    new URL('../workflows/production-controller.yml', import.meta.url),
    'utf8'
  );
  const ruleset = readFileSync(
    new URL('../rulesets/branch-protection.yml', import.meta.url),
    'utf8'
  );
  assert.match(ruleset, /- context: 'PR Ready'/);
  assert.match(controller, /\.aggregatePassed == true/);
  assert.doesNotMatch(
    controller,
    /queueAdvisoryFailures|Storybook Surface Matrix/
  );
});

test('replays an exact failed staging attempt and its dependent skipped production attempt', async () => {
  const deployed = 'a'.repeat(40);
  const previous = 'b'.repeat(40);
  const main = 'c'.repeat(40);
  const repository = 'JovieInc/Jovie';
  const run = (id, workflow, generation, conclusion) => ({
    id,
    conclusion,
    run_attempt: 1,
    display_title: `${workflow === 'production-controller' ? 'Production Controller ' : ''}${generation} from CI 123 attempt 1`,
    path: `.github/workflows/${workflow}.yml`,
    event: 'workflow_run',
    head_branch: 'main',
    head_repository: { full_name: repository },
  });
  const compare = shas => ({
    status: 'ahead',
    ahead_by: shas.length,
    merge_base_commit: { sha: deployed },
    commits: shas.map(sha => ({ sha })),
  });
  const detail =
    'PLAYWRIGHT_ARTIFACT_SECRET_EXPOSURE: categories=inspection-error:1; file-classes=unknown:1';
  const fixtures = {
    'commits/main': { sha: main },
    [`compare/${deployed}...${main}`]: compare([previous, main]),
    [`compare/${deployed}...${previous}`]: compare([previous]),
    'actions/workflows/staging-controller.yml/runs?branch=main&status=completed&per_page=50':
      {
        workflow_runs: [run(10, 'staging-controller', main, 'failure')],
      },
    'actions/workflows/production-controller.yml/runs?branch=main&status=completed&per_page=50':
      {
        workflow_runs: [
          run(7, 'production-controller', previous, 'skipped'),
          run(11, 'production-controller', main, 'skipped'),
        ],
      },
    'actions/runs/10/attempts/1/jobs?per_page=100': {
      jobs: [
        { id: 90, conclusion: 'failure', name: 'Golden Path walk on staging' },
      ],
    },
    'check-runs/90/annotations?per_page=100': [
      { annotation_level: 'failure', message: detail },
    ],
  };
  const receipt = await observeDrift({
    repository,
    api: async route => {
      assert.ok(Object.hasOwn(fixtures, route), route);
      return fixtures[route];
    },
    build: async url => (url.includes('staging.') ? previous : deployed),
    arrival: async () => ({ ok: true, unshippedAgeSeconds: 60 }),
  });
  assert.deepEqual(receipt.metrics, [
    { against: 'main', production_lag_commits: 2, production_lag_minutes: 1 },
    {
      against: 'staging',
      production_lag_commits: 1,
      production_lag_minutes: 1,
    },
  ]);
  assert.deepEqual(receipt.plan, {
    state: 'production-stale',
    action: 'rerun-job',
    alert: false,
  });
  assert.equal(receipt.run.id, 10);
  assert.equal(receipt.failure.jobId, 90);
  assert.equal(receipt.failure.detail, detail);
});

test('records verified lag when a release event arrives before the main CI receipt', async () => {
  const deployed = 'a'.repeat(40);
  const main = 'b'.repeat(40);
  const receipt = await observeDrift({
    repository: 'JovieInc/Jovie',
    build: async () => deployed,
    api: async route => {
      if (route === 'commits/main') return { sha: main };
      if (route === `compare/${deployed}...${main}`) {
        return {
          status: 'ahead',
          ahead_by: 1,
          merge_base_commit: { sha: deployed },
          commits: [{ sha: main }],
        };
      }
      assert.match(
        route,
        /^actions\/workflows\/(staging|production)-controller\.yml\/runs\?/
      );
      return { workflow_runs: [] };
    },
    arrival: async () => ({
      ok: false,
      reason: 'unshipped-arrival-unreadable',
    }),
  });

  assert.deepEqual(receipt.metrics, [
    {
      against: 'main',
      production_lag_commits: 1,
      production_lag_minutes: null,
    },
    {
      against: 'staging',
      production_lag_commits: 0,
      production_lag_minutes: 0,
    },
  ]);
  assert.deepEqual(receipt.plan, { state: 'unknown', action: 'observe' });
  assert.equal(receipt.unknownReason, 'unshipped-arrival-unreadable');
});

test('unknown configuration generation stays explicit in blocker identity', () => {
  const receipt = blockerReceipt({
    run: { workflow: 'production-controller.yml', generation: 'b'.repeat(40) },
    failure: { cause: 'controller-failure', detail: 'controller failed' },
  });
  assert.equal(receipt.configGeneration, 'unknown');
  assert.equal(receipt.owner, 'Gem (release operations)');
  assert.equal(receipt.evidence.runId, null);
});
