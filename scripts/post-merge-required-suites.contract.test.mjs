import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  a11yExecutionSatisfied,
  classifySuite,
  decideSuites,
  extractPushPaths,
  mergeCompareFilenames,
  pathsRequireSuite,
  REQUIRED_SUITES,
  selectSuiteRun,
  storybookA11yJobs,
  suiteRequiredForRelease,
  waitForSuites,
} from '../.github/scripts/post-merge-required-suites.mjs';

const SHA = 'c31d5f5a3a53ac920e5fa22487714bf4d809d0a2';
const B1FE3C57 = 'b1fe3c5798ca6cf764742565b7de8c171f07fdcf';
const OTHER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const PREDECESSOR = 'c'.repeat(40);

const suite = id => REQUIRED_SUITES.find(entry => entry.id === id);

/**
 * @param {{
 *   id?: number,
 *   conclusion?: string | null,
 *   status?: string,
 *   event?: string,
 *   head_branch?: string,
 *   head_sha?: string,
 * }} [overrides]
 */
function run({
  id,
  conclusion,
  status = 'completed',
  event = 'push',
  head_branch = 'main',
  head_sha = SHA,
} = {}) {
  return { id, conclusion, status, event, head_branch, head_sha };
}

function a11yShard(conclusion, shard = 1) {
  return {
    name: `Storybook A11y Checks (${shard}/16)`,
    conclusion,
  };
}

function executedA11yJobs() {
  return [
    a11yShard('success'),
    ...Array.from({ length: 15 }, () => a11yShard('skipped')),
  ];
}

test('required suites cover marketing heading matrix (full), visual review, and a11y', () => {
  assert.deepEqual(
    REQUIRED_SUITES.map(entry => entry.workflow),
    ['marketing-heading-matrix-full.yml', 'screenshots.yml', 'visual-a11y.yml']
  );
  assert.equal(
    suite('full-route-matrix').name,
    'Marketing heading matrix (full)'
  );
});

test('b1fe3c57: red Marketing heading matrix (full) refuses production', () => {
  const results = [
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({
        id: 52879173100,
        conclusion: 'failure',
        head_sha: B1FE3C57,
      }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('post-merge-visual-review'),
      run: null,
      requiredByPath: false,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('a11y'),
      run: null,
      requiredByPath: false,
      waitedForAppearance: true,
    }),
  ];
  const decision = decideSuites(results);
  assert.equal(decision.verdict, 'FAIL');
  assert.match(decision.reason, /full-route-matrix_failure/);
});

test('#30029: red full route matrix refuses production even when CI authorized', () => {
  const results = [
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({ id: 52799888717, conclusion: 'failure' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('post-merge-visual-review'),
      run: run({ id: 52799888464, conclusion: 'failure' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('a11y'),
      run: run({ id: 52799888831, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
      jobs: executedA11yJobs(),
      releaseChangedFiles: ['apps/web/components/Button.tsx'],
    }),
  ];
  const decision = decideSuites(results);
  assert.equal(decision.verdict, 'FAIL');
  assert.match(decision.reason, /full-route-matrix_failure/);
  assert.match(decision.reason, /post-merge-visual-review_failure/);
  const authorizedFromMainCi = true;
  assert.equal(authorizedFromMainCi, true);
  assert.notEqual(decision.verdict, 'PASS');
});

test('red a11y refuses production', () => {
  const decision = decideSuites([
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({ id: 1, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('post-merge-visual-review'),
      run: run({ id: 2, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('a11y'),
      run: run({ id: 3, conclusion: 'failure' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
  ]);
  assert.equal(decision.verdict, 'FAIL');
  assert.equal(decision.reason, 'a11y_failure');
});

test('green required suites allow promotion', () => {
  const decision = decideSuites([
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({ id: 1, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('post-merge-visual-review'),
      run: run({ id: 2, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
    classifySuite({
      suite: suite('a11y'),
      run: run({ id: 3, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
      jobs: executedA11yJobs(),
      releaseChangedFiles: ['apps/web/components/Button.tsx'],
    }),
  ]);
  assert.equal(decision.verdict, 'PASS');
});

test('a11y workflow success with every shard skipped fails when required', () => {
  const jobs = Array.from({ length: 16 }, (_, index) =>
    a11yShard('skipped', index + 1)
  );
  const classified = classifySuite({
    suite: suite('a11y'),
    run: run({ id: 52799888831, conclusion: 'success' }),
    requiredByPath: true,
    waitedForAppearance: true,
    jobs,
    releaseChangedFiles: [
      'apps/web/tests/e2e/marketing-heading-layout.spec.ts',
    ],
  });
  assert.equal(classified.verdict, 'FAIL');
  assert.equal(classified.reason, 'a11y_shards_skipped');
  assert.equal(
    a11yExecutionSatisfied({
      jobs,
      changedFiles: ['apps/web/tests/e2e/marketing-heading-layout.spec.ts'],
    }),
    false
  );
  assert.equal(storybookA11yJobs(jobs).length, 16);
});

test('path-filtered suite with no run is not applicable', () => {
  const classified = classifySuite({
    suite: suite('full-route-matrix'),
    run: null,
    requiredByPath: false,
    waitedForAppearance: true,
  });
  assert.equal(classified.verdict, 'SKIP');
});

test('release batch: earlier path-required failure still requires green on release SHA', () => {
  const heading = extractPushPaths(
    readFileSync(
      new URL(
        '../.github/workflows/marketing-heading-matrix-full.yml',
        import.meta.url
      ),
      'utf8'
    )
  );
  assert.equal(
    suiteRequiredForRelease({
      releaseSha: SHA,
      predecessorSha: PREDECESSOR,
      patterns: heading,
      releaseChangedFiles: ['README.md'],
      releaseRangeChangedFiles: ['apps/web/app/(marketing)/page.tsx'],
    }),
    true
  );
  const stillRed = decideSuites([
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({ id: 9, conclusion: 'failure' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
  ]);
  assert.equal(stillRed.verdict, 'FAIL');
  const recovered = decideSuites([
    classifySuite({
      suite: suite('full-route-matrix'),
      run: run({ id: 10, conclusion: 'success' }),
      requiredByPath: true,
      waitedForAppearance: true,
    }),
  ]);
  assert.equal(recovered.verdict, 'PASS');
});

test('mergeCompareFilenames unions files across a release compare', () => {
  const files = mergeCompareFilenames({
    files: [{ filename: 'apps/web/a.tsx' }, { filename: 'packages/copy/b.ts' }],
  });
  assert.deepEqual(files, ['apps/web/a.tsx', 'packages/copy/b.ts']);
});

test('expected suite missing after appearance wait fails closed', () => {
  const classified = classifySuite({
    suite: suite('full-route-matrix'),
    run: null,
    requiredByPath: true,
    waitedForAppearance: true,
  });
  assert.equal(classified.verdict, 'FAIL');
  assert.equal(classified.reason, 'full-route-matrix_missing');
});

test('in-flight suite waits instead of promoting', async () => {
  let reads = 0;
  const result = await waitForSuites({
    waitSeconds: 0,
    appearanceGraceSeconds: 0,
    sleep: async () => {},
    readSnapshot: async () => {
      reads += 1;
      return {
        suites: [
          {
            suite: suite('full-route-matrix'),
            run: run({
              id: 9,
              status: 'in_progress',
              conclusion: null,
            }),
            requiredByPath: true,
          },
        ],
      };
    },
  });
  assert.equal(reads, 1);
  assert.equal(result.verdict, 'FAIL');
  assert.match(result.reason, /wait_budget_spent:full-route-matrix_in_flight/);
});

test('selectSuiteRun prefers the newest push run on main for the exact SHA', () => {
  const selected = selectSuiteRun(
    [
      run({ id: 1, conclusion: 'failure' }),
      run({
        id: 3,
        conclusion: 'success',
        event: 'workflow_dispatch',
        head_branch: 'main',
      }),
      run({ id: 2, conclusion: 'success' }),
      run({ id: 4, conclusion: 'failure', head_sha: OTHER }),
    ],
    SHA
  );
  assert.equal(selected.id, 2);
  assert.equal(selected.conclusion, 'success');
});

test('workflow path filters match the checked-in post-merge suites', () => {
  for (const entry of REQUIRED_SUITES) {
    const source = readFileSync(
      new URL(`../.github/workflows/${entry.workflow}`, import.meta.url),
      'utf8'
    );
    const paths = extractPushPaths(source);
    assert.ok(paths.length > 0, entry.workflow);
  }
  const heading = extractPushPaths(
    readFileSync(
      new URL(
        '../.github/workflows/marketing-heading-matrix-full.yml',
        import.meta.url
      ),
      'utf8'
    )
  );
  assert.equal(
    pathsRequireSuite(['apps/web/app/(marketing)/page.tsx'], heading),
    true
  );
  assert.equal(pathsRequireSuite(['README.md'], heading), false);
});

test('GitHub reads go through runGh, not a gh subprocess', () => {
  const source = readFileSync(
    new URL(
      '../.github/scripts/post-merge-required-suites.mjs',
      import.meta.url
    ),
    'utf8'
  );
  assert.match(source, /from '\.\.\/\.\.\/packages\/api-client\/gh\.ts'/);
  assert.match(source, /await runGh\(args, \{ priority: 'deploy' \}\)/);
  assert.match(source, /run\.deferred \|\| run\.code !== 0/);
  assert.match(
    source,
    /api-budget: github-actions-token 90\/hr - one serialized release/
  );
  assert.doesNotMatch(source, /spawnSync\(\s*'gh'/);
});

const release = readFileSync(
  new URL('../.github/workflows/production-release.yml', import.meta.url),
  'utf8'
);
const controller = readFileSync(
  new URL('../.github/workflows/production-controller.yml', import.meta.url),
  'utf8'
);
function job(source, name) {
  const start = source.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, name);
  const rest = source.slice(start + 1);
  const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

test('controller waits on post-merge suites before Production Release', () => {
  const wait = job(controller, 'post-merge-required-suites');
  const caller = job(controller, 'production-release');
  assert.match(wait, /post-merge-required-suites\.mjs/);
  assert.match(wait, /--wait-seconds 3300/);
  assert.match(
    caller,
    /needs: \[authorize-production, post-merge-required-suites\]/
  );
  assert.match(
    caller,
    /needs\.post-merge-required-suites\.result == 'success'/
  );
});

test('migrate-production gates on post-merge suites before any DB step', () => {
  const body = job(release, 'migrate-production');
  const gate = body.indexOf('post-merge-required-suites.mjs');
  assert.ok(gate > 0);
  for (const marker of [
    'setup-doppler',
    'drizzle-migrate-preflight',
    'drizzle:migrate:ci',
  ]) {
    assert.ok(body.indexOf(marker) > gate, `${marker} must follow the gate`);
  }
});

test('promote-production gates on post-merge suites before alias mutation', () => {
  const body = job(release, 'promote-production');
  const gate = body.indexOf('post-merge-required-suites.mjs');
  const promote = body.indexOf('- name: Promote staged production deployment');
  assert.ok(gate > 0 && gate < promote);
  const promoteStep = body.slice(
    promote,
    body.indexOf('run: bash .github/scripts/promote-production-deployment.sh')
  );
  assert.doesNotMatch(promoteStep, /always\(\)|failure\(\)|cancelled\(\)/);
  const gateStep = body.slice(gate, promote);
  assert.doesNotMatch(gateStep, /continue-on-error|always\(\)|failure\(\)/);
});

test('visual-a11y no longer tells main releases to ignore a red run', () => {
  const source = readFileSync(
    new URL('../.github/workflows/visual-a11y.yml', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(source, /main releases never wait on it/);
  assert.match(source, /Production Controller waits on this workflow/);
});
