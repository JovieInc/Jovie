import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  classifyProductLanes,
  ProductLaneClassificationError,
} from '../product-lane-classifier.mjs';

test('network policy selects operations without admitting neighboring configuration', () => {
  assert.deepEqual(
    classifyProductLanes(['config/test-network-allowlist.json']).selectedLanes,
    ['operations']
  );
  assert.throws(
    () => classifyProductLanes(['config/unreviewed-policy.json']),
    ProductLaneClassificationError
  );
});

test('the adversarial Vitest config is non-rendering while an unknown sibling still fails closed', () => {
  const file = 'apps/web/lib/eval/adversarial/vitest.config.real-eval.mts';
  assert.deepEqual(routeChangedFiles([file]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/eval/adversarial/presentation.mts';
  assert.deepEqual(routeChangedFiles([file, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('configuration classification preserves actual UI capture requirements', () => {
  const result = routeChangedFiles([
    'apps/web/lib/eval/adversarial/vitest.config.real-eval.mts',
    'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, ['/app/chat']);
  assert.equal(result.missingCoverage, undefined);
});
