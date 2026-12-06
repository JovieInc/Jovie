import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('Customer Voice transport uses functional checks and preserves capture for nearby UI', () => {
  const backend = [
    'apps/web/lib/customer-voice/capture.server.ts',
    'apps/web/lib/customer-voice/signature.ts',
  ];
  assert.equal(routeChangedFiles(backend).shouldReview, false);
  const ui = 'apps/web/lib/customer-voice/InboxPreview.tsx';
  assert.deepEqual(routeChangedFiles([...backend, ui]).missingCoverage, [
    { file: ui, reason: 'unsupported-surface' },
  ]);
});
