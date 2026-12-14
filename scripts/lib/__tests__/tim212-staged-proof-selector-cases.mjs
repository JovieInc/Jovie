import { describe, expect, it } from 'vitest';
import { STRUCTURAL_PYTHON_REGRESSION_COMMANDS } from '../../ci-fast-lanes.mjs';
import {
  buildAffectedTestPlan,
  buildSelectedTestCommands,
} from '../../run-affected-tests.mjs';

describe('TIM-212 staged proof lane coverage', () => {
  it('selects the exact staged proof pair and keeps unknown Python peers full', () => {
    const stagedProofInputs = [
      'scripts/tests/test_lane_runner.py',
      'scripts/tests/tim212_phase_timing.py',
    ];
    const plan = buildAffectedTestPlan(stagedProofInputs);
    expect(plan.mode).toBe('selected');
    expect(plan.lanePythonCoverage).toBe(true);
    expect(buildSelectedTestCommands(plan, '1')).toContainEqual([
      'env',
      ['CI=true', 'bash', '-c', STRUCTURAL_PYTHON_REGRESSION_COMMANDS[0]],
    ]);

    const withUnknownPeer = buildAffectedTestPlan([
      ...stagedProofInputs,
      'scripts/tests/tim212_unknown_peer.py',
    ]);
    expect(withUnknownPeer.mode).toBe('full');
    expect(withUnknownPeer.fallbackReason).toBe(
      'unmapped Python peer mixed with lane coverage'
    );
  });
});
