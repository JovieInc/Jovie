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

// JOV-13165: the Ovie OAuth issuer is server-only token code (moved here so the
// routing-boundaries file stays under the 500-line size limit).
test('OAuth signing and startup configuration checks are non-rendering', () => {
  const files = [
    'apps/web/lib/ovie/mcp/oauth.ts',
    'apps/web/lib/env-validation-rules.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/ovie/mcp/SignInPanel.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});
