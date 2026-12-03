import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('agent-distribution trust-surface emitter is non-rendering', () => {
  const files = [
    'apps/web/lib/agent-distribution/readiness.ts',
    'apps/web/lib/agent-distribution/trust-surface-visual.test.ts',
    'apps/web/lib/agent-distribution/trust-surface-visual.ts',
    'apps/web/scripts/emit-trust-surface-visual.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});
