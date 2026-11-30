import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';
import { runIntakeInteractionProof } from '../../../.github/scripts/pr-visual-intake-interaction.mjs';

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
  errors: [],
};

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
    '--reporter=line,json',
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
      /did not pass/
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
    { ...successfulReport, errors: [{ message: 'global setup failed' }] },
    {},
    'not JSON',
  ]) {
    const { receipts, dependencies } = harness({ report });
    await assert.rejects(
      runIntakeInteractionProof(input, dependencies),
      /did not pass/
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
