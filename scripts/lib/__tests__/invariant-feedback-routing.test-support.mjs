import { expect, it } from 'vitest';
import {
  isInvariantScannedPath,
  readFeedbackGuardPaths,
} from '../../invariants/scanned-paths.mjs';

/** Exhaustive sync inventory + few structural smokes (JOV-16231 lanes pole). */
export function feedbackInventoryPaths() {
  return [
    ...new Set([
      'LESSONS.md',
      'LESSONS.guards.json',
      ...readFeedbackGuardPaths(),
    ]),
  ];
}

export function feedbackStructuralSmokes(paths = feedbackInventoryPaths()) {
  return [
    'LESSONS.md',
    'LESSONS.guards.json',
    paths.find(path => path !== 'LESSONS.md' && path !== 'LESSONS.guards.json'),
  ].filter(Boolean);
}

export function expectFeedbackInventoryScanned(
  paths = feedbackInventoryPaths()
) {
  expect(paths.length).toBeGreaterThan(2);
  for (const path of paths) {
    expect(isInvariantScannedPath(path), path).toBe(true);
  }
}

/** Register the sync inventory contract inside an existing describe. */
export function registerFeedbackInventoryScanContract() {
  it('marks every feedback inventory path as invariant-scanned', () => {
    expectFeedbackInventoryScanned();
  });
}
