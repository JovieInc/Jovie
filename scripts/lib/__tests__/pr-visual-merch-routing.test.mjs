import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const merchBackend = [
  'apps/web/lib/merch/design-generation.ts',
  'apps/web/lib/merch/generation-receipts.ts',
  'apps/web/lib/merch/mockup-enrichment.ts',
];

test('merch generation and enrichment require no visual capture', () => {
  assert.deepEqual(routeChangedFiles(merchBackend), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('merch backend changes do not exempt neighboring presentation code', () => {
  const file = 'apps/web/lib/merch/MerchMockupPanel.tsx';
  assert.deepEqual(routeChangedFiles([...merchBackend, file]).missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});
