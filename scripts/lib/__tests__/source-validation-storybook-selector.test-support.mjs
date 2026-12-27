import assert from 'node:assert/strict';
import { STORYBOOK_PR_STEPS } from './source-validation-migration-constants.test-support.mjs';

/**
 * The Storybook spec selector runs from the trusted base (JOV-18056). Only its
 * script may differ from the baseline; every other field stays the same.
 * Returns false for any other step, which keeps its exact comparison.
 */
export function storybookSelectorRetained(id, name, added, kept) {
  if (id !== 'a11y' || name !== STORYBOOK_PR_STEPS[0]) return false;
  const { run, ...rest } = added ?? {};
  const { run: _baseRun, ...baseRest } = kept ?? {};
  assert.deepEqual(rest, baseRest, `${id}: ${name}`);
  assert.match(String(run), /cp "\$base_selector" "\$selector"/);
  assert.match(String(run), /trap 'rm -f "\$selector"' EXIT/);
  return true;
}
