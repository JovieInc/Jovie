import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';
import { runIntakeInteractionProof } from '../../../.github/scripts/pr-visual-intake-interaction.mjs';
import IntakeOutcomesReporter from '../../../.github/scripts/pr-visual-intake-reporter.mjs';

const route = '/renders/onboarding/intake-retry';
const exactHead = 'a'.repeat(40);
const input = {
  routes: [route],
  exactHead,
  baseUrl: 'http://127.0.0.1:3100',
  outDir: '/visual-artifacts',
};
const successfulReport = {
  stats: { expected: 2, unexpected: 0, flaky: 0, skipped: 0 },
  status: 'passed',
  errorCount: 0,
  suites: [
    {
      specs: [
        {
          tests: [390, 1440].map(() => ({
            projectName: 'chromium',
            status: 'expected',
            results: [{ status: 'passed', retry: 0 }],
          })),
        },
      ],
    },
  ],
};

// A real PNG attachment body is embedded by Playwright's full JSON reporter.
const pngAttachment = {
  name: 'intake-retry-pending-390.png',
  contentType: 'image/png',
  body: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
};

function reportTests(directory, status = 'passed') {
  return [390, 1440].map(width => ({
    location: { file: join(directory, 'waitlist-intake-retry.spec.ts') },
    parent: { project: () => ({ name: 'chromium' }) },
    titlePath: () => [
      '',
      'chromium',
      'waitlist-intake-retry.spec.ts',
      `retry at ${width}px`,
    ],
    outcome: () => (status === 'passed' ? 'expected' : 'unexpected'),
    results: [{ status, retry: 0, attachments: [pngAttachment] }],
  }));
}

function scanReport(directory, path, environment = {}) {
  return spawnSync(
    process.execPath,
    [
      join(
        import.meta.dirname,
        '../../../.github/scripts/guard-playwright-artifacts.mjs'
      ),
      path,
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_WORKSPACE: directory,
        ...environment,
      },
    }
  );
}

/** @param {{result?: {code?: number | null, signal?: string | null, error?: boolean}, report?: unknown}} options */
function harness({
  result = { code: 0, signal: null },
  report = successfulReport,
} = {}) {
  const calls = [];
  const receipts = [];
  const dependencies = {
    cwd: '/review-checkout',
    env: { CI: 'true', GITHUB_RUN_ID: '123', RETAINED_SETTING: 'unchanged' },
    removeOutput: async (...args) => {
      calls.push(['remove', ...args]);
    },
    spawnProcess: (...args) => {
      calls.push(['spawn', ...args]);
      const process = new EventEmitter();
      queueMicrotask(() => {
        if (result.error) process.emit('error', new Error('spawn failed'));
        else process.emit('close', result.code, result.signal);
      });
      return process;
    },
    readReport: async (...args) => {
      calls.push(['read', ...args]);
      return typeof report === 'string' ? report : JSON.stringify(report);
    },
    writeReceipt: async (path, contents) => {
      calls.push(['write', path]);
      receipts.push(JSON.parse(contents));
    },
  };
  return { calls, receipts, dependencies };
}

test('routing selects the same intake fixture for its source, spec, and runner', () => {
  for (const file of [
    'apps/web/components/features/waitlist/WaitlistIntakeChat.tsx',
    'apps/web/tests/e2e/waitlist-intake-retry.spec.ts',
    '.github/scripts/pr-visual-intake-interaction.mjs',
    '.github/scripts/pr-visual-intake-reporter.mjs',
  ]) {
    assert.deepEqual(routeChangedFiles([file]).routes, [route], file);
  }
  for (const file of [
    'apps/web/tests/e2e/unrelated.spec.ts',
    '.github/scripts/unrelated.mjs',
    'apps/web/components/features/waitlist/WaitlistIntakeChat.test.tsx',
  ]) {
    assert.equal(routeChangedFiles([file]).shouldReview, false, file);
  }
});

test('routing the entire follow-up still requires only twelve screenshots', () => {
  const selected = routeChangedFiles([
    'apps/web/components/features/onboarding/OnboardingShell.tsx',
    'apps/web/components/features/onboarding/OnboardingProfilePeekStrip.tsx',
    'apps/web/components/features/profile/ProfileIdentityHeader.tsx',
    'apps/web/components/features/waitlist/WaitlistIntakeChat.tsx',
    'apps/web/tests/e2e/waitlist-intake-retry.spec.ts',
    '.github/scripts/pr-visual-intake-interaction.mjs',
    '.github/scripts/pr-visual-intake-reporter.mjs',
  ]);
  assert.deepEqual(selected.routes, [
    '/demo/showcase/public-profile',
    route,
    '/renders/onboarding/picker',
    '/renders/onboarding/recovery',
    '/renders/onboarding/restored',
    '/renders/onboarding/waitlist-reserved',
  ]);
  assert.equal(selected.routes.length * 2, 12);
  assert.equal(selected.missingCoverage, undefined);
});

test('unrelated captures do not launch a browser interaction process', async () => {
  const { calls, dependencies } = harness();
  await runIntakeInteractionProof({ ...input, routes: ['/'] }, dependencies);
  assert.deepEqual(calls, []);
});

test('missing source identity or an external server cannot start the proof', async () => {
  for (const change of [
    { exactHead: undefined },
    { exactHead: 'main' },
    { baseUrl: 'https://jov.ie' },
  ]) {
    const { calls, dependencies } = harness();
    await assert.rejects(
      runIntakeInteractionProof({ ...input, ...change }, dependencies)
    );
    assert.deepEqual(calls, []);
  }
});

test('both viewports run once on the existing server through the artifact guard', async () => {
  const { calls, receipts, dependencies } = harness();
  const receipt = await runIntakeInteractionProof(input, dependencies);
  assert.deepEqual(
    calls.map(call => call[0]),
    ['remove', 'spawn', 'read', 'write']
  );
  const output = '/review-checkout/apps/web/test-results/pr-visual-intake';
  assert.deepEqual(calls[0], [
    'remove',
    output,
    { recursive: true, force: true },
  ]);
  const [, executable, args, options] = calls[1];
  assert.equal(executable, process.execPath);
  assert.deepEqual(args, [
    '/review-checkout/.github/scripts/guard-playwright-artifacts.mjs',
    '--run',
    '--',
    'pnpm',
    '--filter',
    '@jovie/web',
    'exec',
    'playwright',
    'test',
    'tests/e2e/waitlist-intake-retry.spec.ts',
    '--config=playwright.config.noauth.ts',
    '--project=chromium',
    '--workers=1',
    '--retries=0',
    '--reporter=line,/review-checkout/.github/scripts/pr-visual-intake-reporter.mjs',
    `--output=${output}`,
  ]);
  assert.equal(options.cwd, '/review-checkout');
  assert.equal(options.stdio, 'inherit');
  assert.equal(options.env.RETAINED_SETTING, 'unchanged');
  assert.equal(options.env.GITHUB_RUN_ID, '123');
  assert.equal(options.env.BASE_URL, input.baseUrl);
  assert.equal(options.env.PR_VISUAL_HEAD_SHA, exactHead);
  for (const key of ['E2E_SKIP_WEB_SERVER', 'E2E_SKIP_SEED', 'E2E_SKIP_WARMUP'])
    assert.equal(options.env[key], '1');
  assert.equal(options.env.PLAYWRIGHT_ARTIFACT_PATHS, output);
  assert.equal(
    options.env.PLAYWRIGHT_JSON_OUTPUT_FILE,
    `${output}/results.json`
  );
  assert.equal(options.env.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN, 'true');
  assert.equal(options.env.PLAYWRIGHT_ARTIFACT_ALLOW_IMAGES, 'false');
  assert.equal(options.env.PLAYWRIGHT_ARTIFACT_ALLOW_PUBLIC_IMAGES, 'false');
  assert.equal(receipt.status, 'passed');
  assert.equal(receipt.sourceSha, exactHead);
  assert.equal(receipt.presentationOnly, true);
  assert.deepEqual(receipt.counts, {
    passed: 2,
    failed: 0,
    flaky: 0,
    skipped: 0,
  });
  assert.deepEqual(receipts, [receipt]);
  assert.deepEqual(calls.at(-1), [
    'write',
    '/visual-artifacts/intake-interaction.json',
  ]);
});

test('process failure, cancellation, or launch failure fails without trusting a report', async () => {
  for (const result of [
    { code: 1, signal: null },
    { code: null, signal: 'SIGTERM' },
    { error: true },
  ]) {
    const { calls, receipts, dependencies } = harness({ result });
    await assert.rejects(
      runIntakeInteractionProof(input, dependencies),
      /interaction proof/
    );
    assert.equal(
      calls.some(call => call[0] === 'read'),
      false
    );
    assert.equal(receipts[0].status, 'failed');
    assert.equal(receipts[0].counts, null);
  }
});

test('a zero exit cannot certify skipped, missing, flaky, or malformed test evidence', async () => {
  for (const report of [
    { ...successfulReport, stats: { ...successfulReport.stats, expected: 0 } },
    {
      ...successfulReport,
      stats: { ...successfulReport.stats, expected: 1, skipped: 1 },
    },
    { ...successfulReport, stats: { ...successfulReport.stats, flaky: 1 } },
    {
      ...successfulReport,
      stats: { ...successfulReport.stats, unexpected: 1 },
    },
    { ...successfulReport, errorCount: 1 },
    { ...successfulReport, status: 'failed' },
    { ...successfulReport, suites: [] },
    {
      ...successfulReport,
      suites: [
        {
          specs: [
            {
              tests: [
                {
                  projectName: 'chromium',
                  status: 'expected',
                  results: [],
                },
              ],
            },
          ],
        },
      ],
    },
    {},
    'not JSON',
  ]) {
    const { receipts, dependencies } = harness({ report });
    await assert.rejects(
      runIntakeInteractionProof(input, dependencies),
      /interaction proof/
    );
    assert.equal(receipts[0].status, 'failed');
  }
});

test('the existing visual gate rejects a failed interaction even with a complete manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'intake-proof-gate-'));
  try {
    writeFileSync(
      join(dir, 'routing.json'),
      JSON.stringify({ shouldReview: true, head_sha: exactHead })
    );
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ captures: [] }));
    const evidence = evaluateVisualEvidence({
      artifactDir: dir,
      expectedHeadSha: exactHead,
      stages: { build: 'success', server: 'success', capture: 'failure' },
    });
    assert.equal(evidence.ok, false);
    assert.deepEqual(evidence.failedStages, ['capture']);
    assert.deepEqual(evidence.missingEvidence, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the capture runner awaits the proof and the existing contract lane runs its tests', () => {
  const read = file =>
    readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  assert.match(
    read('.github/scripts/pr-visual-review-capture.mjs'),
    /await runIntakeInteractionProof\(\{ routes, baseUrl, outDir, exactHead \}\);/
  );
  assert.ok(
    read('scripts/ci-fast-lanes.mjs').includes(
      'scripts/lib/__tests__/pr-visual-intake-interaction.test.mjs'
    )
  );
});

test('the selected reporter passes the unchanged guard without embedding screenshot bodies', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'intake-reporter-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const report = join(directory, 'results.json');
  const rawReport = { ...successfulReport, attachments: [pngAttachment] };
  writeFileSync(report, JSON.stringify(rawReport));
  const blocked = scanReport(directory, report);
  assert.equal(blocked.status, 1);
  assert.match(
    blocked.stderr,
    /categories=credential-text:1; file-classes=json:1/
  );
  const { dependencies } = harness();
  dependencies.spawnProcess = (_command, args) => {
    const child = new EventEmitter();
    queueMicrotask(async () => {
      try {
        if (args.includes('--reporter=line,json')) {
          writeFileSync(report, JSON.stringify(rawReport));
        } else {
          const reporter = new IntakeOutcomesReporter({ outputFile: report });
          reporter.onBegin(
            { rootDir: directory },
            { allTests: () => reportTests(directory) }
          );
          reporter.onEnd({ status: 'passed' });
        }
        child.emit('close', scanReport(directory, report).status, null);
      } catch (error) {
        child.emit('error', error);
      }
    });
    return child;
  };
  dependencies.readReport = async () => readFileSync(report, 'utf8');
  const receipt = await runIntakeInteractionProof(input, dependencies);
  assert.equal(receipt.status, 'passed');
  assert.deepEqual(receipt.counts, {
    passed: 2,
    failed: 0,
    flaky: 0,
    skipped: 0,
  });
  assert.equal(
    readFileSync(report, 'utf8').includes(pngAttachment.body),
    false
  );
});

test('the compact report retains failures and global errors without exporting runtime diagnostics', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'intake-reporter-failure-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputFile = join(directory, 'results.json');
  const secret = 'synthetic-report-credential';
  const tests = reportTests(directory, 'failed');
  for (const test of tests) {
    Object.assign(test.results[0], {
      stdout: [secret],
      error: { message: secret },
    });
  }
  const reporter = new IntakeOutcomesReporter({ outputFile });
  reporter.onBegin(
    { rootDir: directory, metadata: { secret } },
    { allTests: () => tests }
  );
  reporter.onError();
  reporter.onEnd({ status: 'failed' });
  const text = readFileSync(outputFile, 'utf8');
  assert.equal(
    scanReport(directory, outputFile, { SESSION_SECRET: secret }).status,
    0
  );
  const report = JSON.parse(text);
  assert.equal(report.status, 'failed');
  assert.equal(report.errorCount, 1);
  assert.deepEqual(report.stats, {
    expected: 0,
    skipped: 0,
    unexpected: 2,
    flaky: 0,
  });
  assert.deepEqual(report.suites[0].specs[0].tests[0].results, [
    { status: 'failed', retry: 0 },
  ]);
  for (const omitted of [
    'config',
    'stdout',
    'attachments',
    secret,
    pngAttachment.body,
  ])
    assert.equal(text.includes(omitted), false);
  const { dependencies } = harness({ report });
  await assert.rejects(
    runIntakeInteractionProof(input, dependencies),
    /interaction proof/
  );
});

test('two expected outcomes require actual first-attempt passing results', async () => {
  // Deliberately invalid report data; the actual runner still uses zero retries.
  const retriedResults = JSON.parse(
    readFileSync(
      new URL(
        './fixtures/pr-visual-intake-retried-results.json',
        import.meta.url
      ),
      'utf8'
    )
  );
  for (const results of [
    [],
    [{ status: 'skipped', retry: 0 }],
    [{ status: 'failed', retry: 0 }],
    retriedResults,
  ]) {
    const report = structuredClone(successfulReport);
    report.suites[0].specs[0].tests[1].results = results;
    const { dependencies } = harness({ report });
    await assert.rejects(
      runIntakeInteractionProof(input, dependencies),
      /interaction proof/
    );
  }
});
