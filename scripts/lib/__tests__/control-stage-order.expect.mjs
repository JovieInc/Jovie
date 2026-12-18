import { expect } from 'vitest';
import {
  buildCompanyRegistryTestCommand,
  buildProjectCreationTestCommand,
  controlCoverageReportsDirectory,
  runControlTestCommands,
} from '../../run-affected-tests.mjs';

/** @param {unknown} args */
function argsList(args) {
  return Array.isArray(args) ? args.map(String) : [];
}

/**
 * Unique stage whose args contain marker. Preserves intended single execution.
 * @param {Array<[string, unknown]>} stages
 * @param {string} marker
 */
function uniqueStage(stages, marker) {
  const hits = stages.filter(([, args]) => argsList(args).includes(marker));
  expect(hits, `unique stage for ${marker}`).toHaveLength(1);
  return hits[0];
}

/**
 * @param {Array<[string, unknown]>} stages
 * @param {string[]} markers
 */
function expectMarkerOrder(stages, markers) {
  let previous = -1;
  for (const marker of markers) {
    const index = stages.findIndex(([, args]) =>
      argsList(args).includes(marker)
    );
    expect(index, `marker present: ${marker}`).toBeGreaterThanOrEqual(0);
    expect(index, `order after previous for ${marker}`).toBeGreaterThan(
      previous
    );
    previous = index;
  }
}

/**
 * Assert prioritizeControlProofs + peeled heavy slots for JOV-16231.
 * Prefer unique-execution / dependency-order / bounded-concurrency contracts
 * over brittle absolute indices (Dec 1 steering; CI-96).
 */
export async function expectControlStageOrder(stages) {
  // Every stage identity remains; length is the current command inventory.
  expect(stages.length).toBeGreaterThanOrEqual(40);

  const native = uniqueStage(
    stages,
    '--coverage.include=lib/native-queue-eval.mjs'
  );
  expect(native[1]).toContain('lib/__tests__/pr-conflict-event.test.mjs');
  expect(native[1]).toContain('--coverage.include=lib/pr-conflict-event.mjs');
  for (const peeled of [
    'lib/__tests__/automation-verify.test.mjs',
    'lib/__tests__/ci-fast-lanes.test.mjs',
    'lib/__tests__/rolling-ci-fx.test.mjs',
    'lib/__tests__/rolling-ci-dispatch.test.mjs',
    '--coverage.include=run-affected-tests.mjs',
    '--coverage.include=merge-queue-backend.mjs',
    'lib/__tests__/ci-script-test-inventory.test.mjs',
    'lib/__tests__/production-lane-range.test.mjs',
    'lib/__tests__/merge-queue-backend.test.mjs',
    'lib/__tests__/golden-path-source-scope.test.mjs',
    'lib/__tests__/golden-path-source-scope-edges.test.mjs',
  ]) {
    expect(native[1]).not.toContain(peeled);
  }

  // First-wave under CONTROL_TEST_CONCURRENCY=6, then measured misc residual
  // band (D→B→A→C from #27465), then demoted heavies. Misc must not sit in
  // unranked rest behind every peeled heavy (CI-98).
  expectMarkerOrder(stages, [
    '--coverage.include=lib/native-queue-eval.mjs',
    '--test-coverage-include=scripts/lib/source-admission-policy.mjs',
    'scripts/lib/__tests__/source-admission-policy-disk.test.mjs',
    'scripts/lib/__tests__/source-admission-policy-ui.test.mjs',
    'lib/__tests__/golden-path-source-scope.test.mjs',
    'lib/__tests__/merge-group-workflow-contract.test.mjs',
    'lib/__tests__/queue-deferred-release-admission.test.mjs',
    'lib/__tests__/ci-script-test-inventory.test.mjs',
    'lib/__tests__/actions-cache-gc.test.mjs',
    'lib/__tests__/preview-env-contract.test.mjs',
    'scripts/lib/__tests__/source-admission-policy-disk-merge.test.mjs',
    'lib/__tests__/golden-path-source-scope-edges.test.mjs',
    'lib/__tests__/automation-verify.test.mjs',
  ]);

  const admission = uniqueStage(
    stages,
    '--test-coverage-include=scripts/lib/source-admission-policy.mjs'
  );
  expect(admission).toEqual([
    'node',
    [
      '--test',
      '--experimental-test-coverage',
      '--test-coverage-include=scripts/lib/source-admission-policy.mjs',
      '--test-coverage-lines=95',
      '--test-coverage-branches=90',
      '--test-coverage-functions=100',
      'scripts/lib/__tests__/source-admission-policy.test.mjs',
    ],
  ]);

  expect(
    uniqueStage(
      stages,
      'scripts/lib/__tests__/source-admission-policy-disk.test.mjs'
    )
  ).toEqual([
    'node',
    ['--test', 'scripts/lib/__tests__/source-admission-policy-disk.test.mjs'],
  ]);
  expect(
    uniqueStage(
      stages,
      'scripts/lib/__tests__/source-admission-policy-ui.test.mjs'
    )
  ).toEqual([
    'node',
    ['--test', 'scripts/lib/__tests__/source-admission-policy-ui.test.mjs'],
  ]);

  const goldenMatrix = uniqueStage(
    stages,
    'lib/__tests__/golden-path-source-scope.test.mjs'
  );
  expect(goldenMatrix[1]).not.toContain('--coverage');
  expect(goldenMatrix[1]).not.toContain(
    'lib/__tests__/golden-path-source-scope-edges.test.mjs'
  );

  uniqueStage(stages, 'lib/__tests__/merge-group-workflow-contract.test.mjs');
  uniqueStage(
    stages,
    'lib/__tests__/ci-fast-merge-queue-compatibility.test.mjs'
  );

  // Demoted but still unique.
  uniqueStage(
    stages,
    'scripts/lib/__tests__/source-admission-policy-disk-merge.test.mjs'
  );
  const goldenEdges = uniqueStage(
    stages,
    'lib/__tests__/golden-path-source-scope-edges.test.mjs'
  );
  expect(goldenEdges[1]).not.toContain('--coverage');

  const automationVerify = uniqueStage(
    stages,
    'lib/__tests__/automation-verify.test.mjs'
  );
  expect(automationVerify[1]).toEqual(
    expect.arrayContaining([
      'lib/__tests__/automation-verify.test.mjs',
      '--coverage.include=run-affected-tests.mjs',
      '--coverage.thresholds.lines=85',
      '--coverage.thresholds.branches=75',
      '--coverage.thresholds.functions=82',
      controlCoverageReportsDirectory('automation-verify'),
    ])
  );

  uniqueStage(stages, 'lib/__tests__/ci-fast-lanes.test.mjs');
  for (const pack of ['1', '2', '3', '4']) {
    expect(
      stages.filter(
        ([cmd, args]) =>
          cmd === 'pnpm' &&
          argsList(args).includes('scripts/run-workflow-contract-pack.mjs') &&
          argsList(args).includes(pack)
      )
    ).toHaveLength(1);
  }
  uniqueStage(stages, 'lib/__tests__/ci-fast-workflow-contract-argv.test.mjs');
  const mqBackend = uniqueStage(
    stages,
    'lib/__tests__/merge-queue-backend.test.mjs'
  );
  expect(mqBackend[1]).toEqual(
    expect.arrayContaining([
      'lib/__tests__/merge-queue-backend.test.mjs',
      '--coverage.include=merge-queue-backend.mjs',
      '--coverage.thresholds.perFile=true',
      '--coverage.thresholds.lines=85',
      '--coverage.thresholds.branches=75',
      '--coverage.thresholds.functions=82',
      controlCoverageReportsDirectory('merge-queue-backend'),
    ])
  );

  expect(stages).toEqual(
    expect.arrayContaining([
      buildCompanyRegistryTestCommand(),
      buildProjectCreationTestCommand(),
    ])
  );

  // Four misc residual packs: unique markers, no coverage, mutual exclusion.
  const miscMarkers = [
    'lib/__tests__/actions-cache-gc.test.mjs',
    'lib/__tests__/ci-script-test-inventory.test.mjs',
    'lib/__tests__/preview-env-contract.test.mjs',
    'lib/__tests__/queue-deferred-release-admission.test.mjs',
  ];
  const miscStages = miscMarkers.map(marker => uniqueStage(stages, marker));
  for (const [, args] of miscStages) {
    expect(args).not.toContain('--coverage');
    expect(args).not.toContain(
      'lib/__tests__/golden-path-source-scope.test.mjs'
    );
  }
  expect(miscStages[0][1]).not.toContain(
    'lib/__tests__/ci-script-test-inventory.test.mjs'
  );
  expect(miscStages[1][1]).toEqual(
    expect.arrayContaining([
      'lib/__tests__/ci-script-test-inventory.test.mjs',
      'lib/__tests__/design-exception-registry.test.mjs',
    ])
  );
  expect(miscStages[1][1]).not.toContain(
    'lib/__tests__/preview-env-contract.test.mjs'
  );
  expect(miscStages[2][1]).not.toContain(
    'lib/__tests__/ci-script-test-inventory.test.mjs'
  );
  expect(miscStages[2][1]).not.toContain(
    'lib/__tests__/design-exception-registry.test.mjs'
  );
  expect(miscStages[3][1]).not.toContain(
    'lib/__tests__/preview-env-contract.test.mjs'
  );
  expect(miscStages[3][1]).not.toContain(
    'lib/__tests__/ci-script-test-inventory.test.mjs'
  );

  uniqueStage(stages, '--coverage.include=lib/ownerless-recovery-policy.mjs');
  const productionLane = uniqueStage(
    stages,
    'lib/__tests__/production-lane-range.test.mjs'
  );
  expect(productionLane[0]).toBe('pnpm');
  expect(productionLane[1]).toEqual(
    expect.arrayContaining([
      'lib/__tests__/production-lane-range.test.mjs',
      '--coverage.include=lib/production-lane-range.mjs',
      '--coverage.thresholds.perFile=true',
      '--coverage.thresholds.statements=75',
      '--coverage.thresholds.lines=75',
      '--coverage.thresholds.branches=70',
      '--coverage.thresholds.functions=90',
      controlCoverageReportsDirectory('production-lane-range'),
    ])
  );

  expect(
    uniqueStage(
      stages,
      '--test-coverage-include=scripts/dependabot-workflow-run-adapter.mjs'
    )
  ).toEqual([
    'node',
    [
      '--test',
      '--experimental-test-coverage',
      '--test-coverage-include=scripts/dependabot-workflow-run-adapter.mjs',
      '--test-coverage-lines=95',
      'scripts/lib/__tests__/dependabot-workflow-run-adapter.test.mjs',
    ],
  ]);
  expect(
    uniqueStage(stages, 'lib/__tests__/dependabot-update-policy.test.mjs')
  ).toEqual([
    'pnpm',
    [
      'exec',
      'vitest',
      '--root',
      'scripts',
      '--config',
      'vitest.config.mts',
      'run',
      'lib/__tests__/dependabot-update-policy.test.mjs',
      '--coverage.enabled',
      '--coverage.provider=v8',
      '--coverage.include=dependabot-update-policy.mjs',
      '--coverage.thresholds.lines=95',
      '--coverage.thresholds.branches=90',
      '--coverage.thresholds.functions=95',
      controlCoverageReportsDirectory('dependabot-update-policy'),
    ],
  ]);

  uniqueStage(stages, '--coverage.include=pr-conflict-handler.mjs');
  expect(stages.some(([, args]) => argsList(args).includes('@jovie/web'))).toBe(
    true
  );

  for (const include of [
    '.github/scripts/production-continuity.mjs',
    '.github/scripts/production-continuity-arrival.mjs',
  ]) {
    expect(uniqueStage(stages, `--test-coverage-include=${include}`)).toEqual([
      'node',
      [
        '--test',
        '--experimental-test-coverage',
        `--test-coverage-include=${include}`,
        '--test-coverage-lines=95',
        '--test-coverage-branches=90',
        '--test-coverage-functions=90',
        '.github/scripts/production-continuity.test.mjs',
        '.github/scripts/production-continuity-arrival.test.mjs',
        '.github/scripts/production-continuity-limits.test.mjs',
      ],
    ]);
  }

  expect(
    uniqueStage(
      stages,
      '.github/scripts/production-continuity-workflow.test.mjs'
    )
  ).toEqual([
    'node',
    ['--test', '.github/scripts/production-continuity-workflow.test.mjs'],
  ]);

  for (const [include, testFile, lines, branches, functions] of [
    [
      '.github/scripts/vercel-output-manifest.mjs',
      '.github/scripts/vercel-output-manifest.test.mjs',
      '90',
      '85',
      '90',
    ],
    [
      '.github/scripts/vercel-output-validate.mjs',
      '.github/scripts/vercel-output-validate.test.mjs',
      '90',
      '85',
      '90',
    ],
    [
      '.github/scripts/production-input-provenance.mjs',
      '.github/scripts/production-input-provenance.test.mjs',
      '85',
      '75',
      '90',
    ],
    [
      'scripts/lib/publish-coverage-report.mjs',
      'scripts/publish-coverage-report.test.mjs',
      '95',
      '90',
      '90',
    ],
    [
      'scripts/lib/coverage-surface-files.mjs',
      'scripts/coverage-surface-files.test.mjs',
      '100',
      '100',
      '100',
    ],
    [
      'scripts/invariants/sonar-repair-contract.mjs',
      'scripts/invariants/sonar-repair-contract.test.mjs',
      '95',
      '80',
      '95',
    ],
    [
      'scripts/normalize-sonar-lcov.mjs',
      'scripts/normalize-sonar-lcov.test.mjs',
      '100',
      '100',
      '100',
    ],
  ]) {
    expect(uniqueStage(stages, `--test-coverage-include=${include}`)).toEqual([
      'node',
      [
        '--test',
        '--experimental-test-coverage',
        `--test-coverage-include=${include}`,
        `--test-coverage-lines=${lines}`,
        `--test-coverage-branches=${branches}`,
        `--test-coverage-functions=${functions}`,
        testFile,
      ],
    ]);
  }

  expect(uniqueStage(stages, 'test:rolling-ci-fx:coverage')).toEqual([
    'pnpm',
    ['run', 'test:rolling-ci-fx:coverage'],
  ]);

  const visited = [];
  expect(
    await runControlTestCommands(async (command, args) => {
      visited.push([command, args]);
      return 0;
    })
  ).toBe(0);
  expect(visited).toEqual(stages);
}
