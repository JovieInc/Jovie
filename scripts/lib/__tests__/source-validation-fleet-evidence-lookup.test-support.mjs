import assert from 'node:assert/strict';

// 2026-12-08 (D2): PR Ready used to substitute an empty run list when the
// evidence lookup itself failed, which read as "missing" and hid the cause
// (#28392: a completed passing run for the head existed). A failed lookup now
// exits 75 with the real cause. Everything else in the step must stay
// byte-identical to base, so the original-jobs contract still guards it.
const BASE_FAILED_LOOKUP = `if [ "$rc" -ne 0 ]; then
  runs='{"workflow_runs":[]}'
fi
`;
const GUARDED_FAILED_LOOKUP =
  /\n# A failed lookup is not an empty answer\.[\s\S]*?\nfi\n/;

/**
 * @template {{ name?: string, run?: string }} S
 * @template {{ steps: S[] }} J
 * @param {J} actual
 * @param {{ steps: S[] }} baseline
 * @returns {J}
 */
export function normalizeFleetEvidenceLookupFailure(actual, baseline) {
  const name = 'Require fleet-rule evidence';
  const step = actual.steps.find(item => item.name === name);
  const base = baseline.steps.find(item => item.name === name);
  assert.ok(step && base, name);
  const guarded = String(step.run).match(GUARDED_FAILED_LOOKUP)?.[0];
  assert.ok(guarded, 'the failed lookup must not be invented as an empty list');
  // Fixtures compare the current tree with a clone of itself; the guarded block
  // is then on both sides and there is nothing to normalize back to base.
  if (String(base.run).includes('# A failed lookup is not an empty answer'))
    return actual;
  const rebuilt = String(step.run).replace(guarded, `\n${BASE_FAILED_LOOKUP}`);
  assert.equal(
    rebuilt,
    base.run,
    'only the failed-lookup block may differ from base'
  );
  return {
    ...actual,
    steps: actual.steps.map(item =>
      item === step ? { ...item, run: base.run } : item
    ),
  };
}
