import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('claim payment state is non-rendering without exempting neighboring UI', () => {
  const file = 'apps/web/lib/claim/claim-verification.ts';
  assert.deepEqual(routeChangedFiles([file]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/claim/ClaimProofPanel.tsx';
  assert.deepEqual(routeChangedFiles([file, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});
