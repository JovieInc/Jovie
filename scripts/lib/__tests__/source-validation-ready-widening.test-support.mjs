import assert from 'node:assert/strict';

/**
 * PR Ready may need a newly added job (visual: the rendered UI lane, called
 * since 2026-11-29). Its success list must name every needed job; once that
 * holds, compare the rest of PR Ready against origin/main without the new
 * needs, so nothing else on the job can drift.
 * @template {{ run?: string }} S
 * @template {{ needs?: string | string[], steps: S[] }} J
 * @param {J} actual
 * @param {{ steps: S[] }} baseline
 * @param {(id: string) => boolean} keep
 * @returns {J}
 */
export function normalizeReadyWidening(actual, baseline, keep) {
  const needs = [actual.needs ?? []].flat();
  assert.equal(
    actual.steps[0].run,
    `test "$RESULTS" = '${needs.map(() => 'success').join(',')}'`
  );
  return {
    ...actual,
    needs: needs.filter(keep),
    steps: [
      { ...actual.steps[0], run: baseline.steps[0].run },
      ...actual.steps.slice(1),
    ],
  };
}
