import { expect } from 'vitest';

/** Peeled control Vitest files that must leave the residual native suite. */
export const CONTROL_HEAVY_PEEL_TEST_FILES = [
  'lib/__tests__/automation-verify.test.mjs',
  'lib/__tests__/ci-fast-lanes.test.mjs',
  'lib/__tests__/ci-fast-workflow-contract.test.mjs',
  'lib/__tests__/ci-fast-workflow-contract-argv.test.mjs',
  'lib/__tests__/merge-group-workflow-contract.test.mjs',
];

/** Covered solely by `test:rolling-ci-fx:coverage` — must not also sit in native. */
export const CONTROL_NATIVE_DEDUPED_TEST_FILES = [
  'lib/__tests__/rolling-ci-fx.test.mjs',
  'lib/__tests__/rolling-ci-dispatch.test.mjs',
];

/** Owns its dedicated coverage slot — must not also sit in native / misc packs. */
export const CONTROL_NATIVE_SINGLETON_TEST_FILES = [
  'lib/__tests__/production-lane-range.test.mjs',
  'lib/__tests__/merge-queue-backend.test.mjs',
  'lib/__tests__/golden-path-source-scope.test.mjs',
  'lib/__tests__/golden-path-source-scope-edges.test.mjs',
];

/** Coverage includes that travel with peeled / singleton slots. */
const NATIVE_EXCLUDED_COVERAGE_INCLUDES = [
  '--coverage.include=run-affected-tests.mjs',
  '--coverage.include=merge-queue-backend.mjs',
];

/** Assert native coverage args exclude every peeled heavy + singleton. */
export function expectNativeControlExcludesPeeled(nativeArgs) {
  for (const peeled of [
    ...CONTROL_HEAVY_PEEL_TEST_FILES,
    ...CONTROL_NATIVE_DEDUPED_TEST_FILES,
    ...CONTROL_NATIVE_SINGLETON_TEST_FILES,
    'lib/__tests__/ownerless-recovery-policy.test.mjs',
  ]) {
    expect(nativeArgs).not.toContain(peeled);
  }
  for (const include of NATIVE_EXCLUDED_COVERAGE_INCLUDES) {
    expect(nativeArgs).not.toContain(include);
  }
}

/** Assert JOV-16231 peel: heavies leave native, AV keeps run-affected coverage. */
export function expectControlHeavyPeel(scriptCommand, capturedCommands) {
  for (const peeled of CONTROL_HEAVY_PEEL_TEST_FILES) {
    expect(scriptCommand.split(' ')).not.toContain(peeled);
    if (peeled === 'lib/__tests__/ci-fast-workflow-contract.test.mjs') {
      // Four complementary pack runners (JOVIE_WF_CONTRACT_PACK=1|2|3|4).
      const packCommands = capturedCommands.filter(command =>
        command.includes('exec node scripts/run-workflow-contract-pack.mjs')
      );
      expect(packCommands, peeled).toHaveLength(4);
      expect(
        packCommands.some(command =>
          command.includes('exec node scripts/run-workflow-contract-pack.mjs 1')
        )
      ).toBe(true);
      expect(
        packCommands.some(command =>
          command.includes('exec node scripts/run-workflow-contract-pack.mjs 2')
        )
      ).toBe(true);
      expect(
        packCommands.some(command =>
          command.includes('exec node scripts/run-workflow-contract-pack.mjs 3')
        )
      ).toBe(true);
      expect(
        packCommands.some(command =>
          command.includes('exec node scripts/run-workflow-contract-pack.mjs 4')
        )
      ).toBe(true);
      continue;
    }
    const peeledCommands = capturedCommands.filter(
      command =>
        command.startsWith('exec vitest --root scripts ') &&
        command.includes(`run ${peeled}`) &&
        !command.includes('lib/__tests__/native-queue-group-evidence.test.mjs')
    );
    expect(peeledCommands, peeled).toHaveLength(1);
  }
  for (const deduped of [
    ...CONTROL_NATIVE_DEDUPED_TEST_FILES,
    ...CONTROL_NATIVE_SINGLETON_TEST_FILES,
  ]) {
    expect(scriptCommand.split(' ')).not.toContain(deduped);
  }
  // Four misc residual packs after #27455 (CI-93): markers one per pack A–D.
  const residualCommands = capturedCommands.filter(
    command =>
      command.startsWith('exec vitest --root scripts ') &&
      !command.includes('--coverage') &&
      (command.includes('lib/__tests__/actions-cache-gc.test.mjs') ||
        command.includes('lib/__tests__/ci-script-test-inventory.test.mjs') ||
        command.includes('lib/__tests__/preview-env-contract.test.mjs') ||
        command.includes(
          'lib/__tests__/queue-deferred-release-admission.test.mjs'
        ))
  );
  expect(residualCommands).toHaveLength(4);
  for (const residual of residualCommands) {
    for (const singleton of CONTROL_NATIVE_SINGLETON_TEST_FILES) {
      expect(residual.split(' ')).not.toContain(singleton);
    }
  }
  expect(scriptCommand).not.toContain(
    '--coverage.include=run-affected-tests.mjs'
  );
  expect(scriptCommand).not.toContain(
    '--coverage.include=merge-queue-backend.mjs'
  );
  const automationVerifyCoverage = capturedCommands.filter(
    command =>
      command.includes('lib/__tests__/automation-verify.test.mjs') &&
      command.includes('--coverage.include=run-affected-tests.mjs')
  );
  expect(automationVerifyCoverage).toHaveLength(1);
  const productionCommands = capturedCommands.filter(command =>
    command.includes('--coverage.include=lib/production-lane-range.mjs')
  );
  expect(productionCommands).toHaveLength(1);
  expect(productionCommands[0]).toContain(
    'lib/__tests__/production-lane-range.test.mjs'
  );
  const mergeQueueBackendCommands = capturedCommands.filter(
    command =>
      command.includes('--coverage.include=merge-queue-backend.mjs') &&
      command.includes('lib/__tests__/merge-queue-backend.test.mjs')
  );
  expect(mergeQueueBackendCommands).toHaveLength(1);
  const goldenPathSourceScopeCommands = capturedCommands.filter(
    command =>
      command.startsWith('exec vitest --root scripts ') &&
      command.includes('run lib/__tests__/golden-path-source-scope.test.mjs') &&
      !command.includes('golden-path-source-scope-edges.test.mjs') &&
      !command.includes('--coverage')
  );
  expect(goldenPathSourceScopeCommands).toHaveLength(1);
  const goldenPathSourceScopeEdgesCommands = capturedCommands.filter(
    command =>
      command.startsWith('exec vitest --root scripts ') &&
      command.includes(
        'run lib/__tests__/golden-path-source-scope-edges.test.mjs'
      ) &&
      !command.includes('--coverage')
  );
  expect(goldenPathSourceScopeEdgesCommands).toHaveLength(1);
  expect(
    capturedCommands.some(command =>
      command.includes('test:rolling-ci-fx:coverage')
    )
  ).toBe(true);
}
