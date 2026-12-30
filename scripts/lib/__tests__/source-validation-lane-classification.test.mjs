import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { gitReadEnv } from './source-git-read.test-support.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CLASSIFIER = 'scripts/lib/product-lane-classifier.mjs';
const { load } = createRequire(import.meta.url)('js-yaml');
/** @type {any} */
const workflow = load(
  readFileSync(
    join(REPO_ROOT, '.github/workflows/source-validation.yml'),
    'utf8'
  )
);
const step = workflow.jobs.deterministic.steps.find(
  (/** @type {any} */ s) =>
    s.name === 'Classify product lanes with the trusted base classifier'
);

// Hooks export GIT_DIR and friends; a nested repo must not inherit them.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);
const git = (cwd, ...args) => {
  const result = spawnSync('git', args, {
    maxBuffer: 256 * 1024 * 1024,
    cwd,
    env,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
};
const write = (root, path, content) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

// Runs the real workflow step in a PR checkout whose trusted base (origin/main)
// carries today's classifier, so the PR cannot weaken the rule it is judged by.
function runStep(prPaths, { patchClassifier = false } = {}) {
  // Real path, as on CI runners: the classifier's entry-point check compares
  // its own URL with argv[1], which a /var -> /private/var symlink breaks.
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), 'pr-lane-classification-'))
  );
  try {
    const origin = join(root, 'origin.git');
    const work = join(root, 'work');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', work);
    git(work, 'config', 'user.email', 'test@example.com');
    git(work, 'config', 'user.name', 'test');
    mkdirSync(join(work, 'scripts/lib'), { recursive: true });
    copyFileSync(join(REPO_ROOT, CLASSIFIER), join(work, CLASSIFIER));
    write(work, 'apps/web/page.tsx', 'export {};\n');
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'base');
    git(work, 'remote', 'add', 'origin', origin);
    git(work, 'push', '-q', 'origin', 'main');
    git(work, 'switch', '-q', '-c', 'pr');
    for (const path of prPaths) write(work, path, 'changed\n');
    if (patchClassifier) {
      // A PR that "maps" its own new path must still be judged by the base.
      writeFileSync(
        join(work, CLASSIFIER),
        readFileSync(join(work, CLASSIFIER), 'utf8').replace(
          '/^(apps\\/(web|ovie|extension)\\/|',
          '/^(skills\\/|apps\\/(web|ovie|extension)\\/|'
        )
      );
    }
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'pr');
    const runnerTemp = join(root, 'runner-temp');
    mkdirSync(runnerTemp);
    const githubOutput = join(root, 'github-output.txt');
    writeFileSync(githubOutput, '');
    const result = spawnSync('bash', ['-c', step.run], {
      cwd: work,
      encoding: 'utf8',
      env: {
        ...env,
        ...gitReadEnv(workflow),
        RUNNER_TEMP: runnerTemp,
        BASE_BRANCH: 'main',
        EXPECTED_HEAD: git(work, 'rev-parse', 'HEAD'),
        GITHUB_OUTPUT: githubOutput,
      },
    });
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      outputs: readFileSync(githubOutput, 'utf8'),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** @param {any} source */
function assertRequiredClassifier(source) {
  const job = source.jobs.deterministic;
  assert.equal(
    job.if,
    "needs.source-base.outputs.verdict != 'success' && needs.source-base.outputs.verdict != 'failure'"
  );
  assert.equal(job['continue-on-error'], undefined);
  assert.deepEqual(Object.keys(job.strategy.matrix), ['lane']);
  assert.equal(
    job.strategy.matrix.lane.filter(
      (/** @type {string} */ lane) => lane === 'types'
    ).length,
    1
  );
  const classifiers = job.steps.filter(
    (/** @type {any} */ candidate) =>
      candidate.name ===
      'Classify product lanes with the trusted base classifier'
  );
  assert.equal(classifiers.length, 1);
  const classifier = classifiers[0];
  assert.equal(classifier.if, "matrix.lane == 'types'");
  assert.equal(classifier.id, 'product-lanes');
  assert.equal(classifier['continue-on-error'], undefined);
  const budget = job.steps.find(
    (/** @type {any} */ candidate) =>
      candidate.name === 'Check desktop bundle budget'
  );
  assert.ok(budget, 'source PR must check the desktop bundle budget');
  assert.equal(
    budget.if,
    "matrix.lane == 'types' && steps.product-lanes.outputs.run_macos == 'true'"
  );
  assert.equal(budget.run, 'pnpm --filter @jovie/desktop run test:bundle-size');
  assert.equal(budget['continue-on-error'], undefined);
  assert.match(
    classifier.run,
    /git show "\$trusted_ref:scripts\/lib\/product-lane-classifier\.mjs"/
  );

  const ready = source.jobs.ready;
  assert.equal(
    ready.if,
    "${{ always() && github.event.pull_request.state != 'closed' && github.event.pull_request.merged != true }}"
  );
  assert.ok(ready.needs.includes('deterministic'));
  const proof = ready.steps.find(
    (/** @type {any} */ candidate) =>
      candidate.name === 'Require every source proof'
  );
  assert.ok(proof, 'PR Ready must require every source proof');
  assert.equal(proof.if, undefined);
  assert.equal(proof['continue-on-error'], undefined);
  assert.equal(proof.env.RESULTS, "${{ join(needs.*.result, ',') }}");
  assert.ok(
    proof.run.includes(
      `test "$RESULTS" = '${ready.needs.map(() => 'success').join(',')}'`
    )
  );
}

test('source PR Ready requires the trusted classifier on the types lane for every PR', () => {
  assertRequiredClassifier(workflow);
});

/** @type {Array<[string, (source: any) => void]>} */
const optionalClassifierMutations = [
  [
    'missing types lane',
    source => {
      source.jobs.deterministic.strategy.matrix.lane = ['control'];
    },
  ],
  [
    'excluded types lane',
    source => {
      source.jobs.deterministic.strategy.matrix.exclude = [{ lane: 'types' }];
    },
  ],
  [
    'conditional job',
    source => {
      source.jobs.deterministic.if = 'false';
    },
  ],
  [
    'allowed job failure',
    source => {
      source.jobs.deterministic['continue-on-error'] = true;
    },
  ],
  [
    'metadata reuse skips classification',
    source => {
      source.jobs.deterministic.steps.find(
        (/** @type {any} */ candidate) => candidate.name === step.name
      ).if += " && steps.reuse.outputs.reuse != 'true'";
    },
  ],
  [
    'allowed classifier failure',
    source => {
      source.jobs.deterministic.steps.find(
        (/** @type {any} */ candidate) => candidate.name === step.name
      )['continue-on-error'] = true;
    },
  ],
  [
    'missing aggregate dependency',
    source => {
      source.jobs.ready.needs = source.jobs.ready.needs.filter(
        (/** @type {string} */ id) => id !== 'deterministic'
      );
    },
  ],
  [
    'incomplete aggregate',
    source => {
      source.jobs.ready.steps.find(
        (/** @type {any} */ candidate) =>
          candidate.name === 'Require every source proof'
      ).run = 'test "$RESULTS" = \'success\'';
    },
  ],
];
for (const [name, mutate] of optionalClassifierMutations) {
  test(`classifier contract rejects ${name}`, () => {
    const changed = structuredClone(workflow);
    mutate(changed);
    assert.throws(() => assertRequiredClassifier(changed));
  });
}

test('an unclassified path fails at PR time with the merge-group message', () => {
  const { status, output } = runStep(['skills/foo/SKILL.md']);
  assert.equal(status, 1, output);
  assert.match(
    output,
    /::error::Product lane classification failed: Unmapped changed paths: skills\/foo\/SKILL\.md\./
  );
});

test('the PR cannot classify its own new path by editing the classifier', () => {
  const { status, output } = runStep(['skills/foo/SKILL.md'], {
    patchClassifier: true,
  });
  assert.equal(status, 1, output);
  assert.match(output, /Unmapped changed paths: skills\/foo\/SKILL\.md/);
});

test('a classifier that never runs fails closed instead of passing', () => {
  assert.match(step.run, /test -s "\$lane_dir\/receipt\.json"/);
});

test('mapped paths pass', () => {
  const { status, output } = runStep([
    'apps/web/app/page.tsx',
    'scripts/example.mjs',
  ]);
  assert.equal(status, 0, output);
});

const DESKTOP_BUNDLE_PR_29602 = [
  'apps/desktop/scripts/desktop-shell-contract.test.mjs',
  'apps/desktop/src/main.ts',
  'apps/web/.storybook/story-catalog.ts',
  'apps/web/app/desktop-auth/DesktopAuthClient.test.tsx',
  'apps/web/app/desktop-auth/DesktopAuthClient.tsx',
  'apps/web/app/desktop-auth/DesktopAuthCodeForm.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.cert.json',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.stories.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.test.tsx',
  'apps/web/app/desktop-auth/DesktopAuthPhoneStep.tsx',
  'apps/web/app/desktop-auth/DesktopAuthSharedView.tsx',
  'apps/web/app/desktop-auth/MacCinematicSurface.test.tsx',
  'apps/web/app/desktop-auth/MacCinematicSurface.tsx',
  'apps/web/lib/utils/qr-code.ts',
  'apps/web/tests/e2e/desktop-auth-layout.spec.ts',
  'apps/web/tests/unit/app/desktop-auth-page.test.tsx',
  'apps/web/tests/unit/storybook/next-themes-resolution.test.tsx',
  'docs/macos/desktop-auth.md',
];

test('jovie#29602 changed files publish run_macos so the bundle check runs', () => {
  const { status, output, outputs } = runStep(DESKTOP_BUNDLE_PR_29602);
  assert.equal(status, 0, output);
  assert.match(outputs, /^run_macos=true$/m);
});

test('a web-only change publishes run_macos=false so the bundle check does not run', () => {
  const { status, output, outputs } = runStep(['apps/web/app/about/page.tsx']);
  assert.equal(status, 0, output);
  assert.match(outputs, /^run_macos=false$/m);
});
