import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

/** Hosted control pole: automation-verify owns run-affected-tests coverage and
 * dominates the native-queue wall (~37s hosted). The three contract Vitest files
 * still serialize inside that suite when left there (~31s / ~26s / ~14s). Peel
 * all four into their own control slots so they overlap the residual coverage
 * bundle and source-admission (JOV-16231 Ready critical path).
 */
export const CI_CONTROL_AUTOMATION_VERIFY_TEST =
  'scripts/lib/__tests__/automation-verify.test.mjs';

export const CI_CONTROL_HEAVY_SCRIPT_TESTS = [
  CI_CONTROL_AUTOMATION_VERIFY_TEST,
  'scripts/lib/__tests__/ci-fast-lanes.test.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract.test.mjs',
  'scripts/lib/__tests__/merge-group-workflow-contract.test.mjs',
];

/** Already covered by `pnpm test:rolling-ci-fx:coverage` (control stage tail).
 * Keeping them inside the residual native Vitest pool duplicates work and the
 * hosted 15s git-plan test starves under control concurrency + structural MG
 * load (merge-group `ci-fast (structural python)` on #27402).
 */
export const CI_CONTROL_NATIVE_DEDUPED_SCRIPT_TESTS = [
  'scripts/lib/__tests__/rolling-ci-fx.test.mjs',
  'scripts/lib/__tests__/rolling-ci-dispatch.test.mjs',
];

export function controlCoverageReportsDirectory(
  name,
  base = process.env.RUNNER_TEMP || tmpdir()
) {
  return `--coverage.reportsDirectory=${resolve(base, 'jovie-control-coverage', name)}`;
}

/** @param {{ scriptTests: string[], ownerlessTest: string, ownerlessCoverageArgs: string[] }} input */
export function buildControlCoverageCommands({
  scriptTests,
  ownerlessTest,
  ownerlessCoverageArgs,
}) {
  const heavyExcluded = new Set([
    ownerlessTest,
    ...CI_CONTROL_HEAVY_SCRIPT_TESTS,
    ...CI_CONTROL_NATIVE_DEDUPED_SCRIPT_TESTS,
  ]);
  const nativeCoverageArgs = [
    'exec',
    'vitest',
    '--root',
    'scripts',
    '--config',
    'vitest.config.mts',
    'run',
    ...scriptTests
      .filter(file => !heavyExcluded.has(file))
      .map(file => file.replace(/^scripts\//, '')),
    '--coverage',
    '--coverage.include=merge-queue-backend.mjs',
    '--coverage.include=lib/merge-group-admission.mjs',
    '--coverage.include=lib/merge-queue-guard.mjs',
    '--coverage.include=lib/native-queue-group-evidence.mjs',
    '--coverage.include=lib/native-queue-policy-evidence.mjs',
    '--coverage.include=lib/native-queue-eval.mjs',
    '--coverage.include=native-queue-eval.mjs',
    // run-affected-tests.mjs coverage moves with automation-verify (peeled).
    '--coverage.include=lib/git-base-ref.mjs',
    '--coverage.include=lib/github-open-prs-rest.mjs',
    '--coverage.include=lib/pr-conflict-event.mjs',
    '--coverage.include=lib/pr-conflict-handler.mjs',
    '--coverage.include=lib/product-lane-classifier.mjs',
    '--coverage.include=lib/sentry-validation-observation.mjs',
    '--coverage.thresholds.perFile=true',
    '--coverage.thresholds.lines=85',
    '--coverage.thresholds.branches=75',
    '--coverage.thresholds.functions=82',
    controlCoverageReportsDirectory('native-queue'),
  ];
  const automationVerifyCommand = [
    'pnpm',
    [
      'exec',
      'vitest',
      '--root',
      'scripts',
      '--config',
      'vitest.config.mts',
      'run',
      CI_CONTROL_AUTOMATION_VERIFY_TEST.replace(/^scripts\//, ''),
      '--coverage',
      '--coverage.include=run-affected-tests.mjs',
      '--coverage.thresholds.perFile=true',
      '--coverage.thresholds.lines=85',
      '--coverage.thresholds.branches=75',
      '--coverage.thresholds.functions=82',
      controlCoverageReportsDirectory('automation-verify'),
    ],
  ];
  const heavyCommands = CI_CONTROL_HEAVY_SCRIPT_TESTS.filter(
    file => file !== CI_CONTROL_AUTOMATION_VERIFY_TEST
  ).map(file => [
    'pnpm',
    [
      'exec',
      'vitest',
      '--root',
      'scripts',
      '--config',
      'vitest.config.mts',
      'run',
      file.replace(/^scripts\//, ''),
    ],
  ]);
  const ownerlessCoverageArgsList = [
    'exec',
    'vitest',
    '--root',
    'scripts',
    '--config',
    'vitest.config.mts',
    'run',
    ownerlessTest.replace(/^scripts\//, ''),
    '--maxWorkers',
    '1',
    ...ownerlessCoverageArgs,
    controlCoverageReportsDirectory('ownerless-recovery'),
  ];
  return [
    // Native coverage suite first so prioritizeControlProofs keeps it as the
    // lead control stage (observation-failure contracts pin stages[0]).
    ['pnpm', nativeCoverageArgs],
    automationVerifyCommand,
    ...heavyCommands,
    ['pnpm', ownerlessCoverageArgsList],
    [
      'pnpm',
      [
        'exec',
        'vitest',
        '--root',
        'scripts',
        '--config',
        'vitest.config.mts',
        'run',
        'lib/__tests__/production-lane-range.test.mjs',
        '--coverage',
        '--coverage.include=lib/production-lane-range.mjs',
        '--coverage.thresholds.perFile=true',
        '--coverage.thresholds.statements=75',
        '--coverage.thresholds.lines=75',
        '--coverage.thresholds.branches=70',
        '--coverage.thresholds.functions=90',
        controlCoverageReportsDirectory('production-lane-range'),
      ],
    ],
  ];
}
