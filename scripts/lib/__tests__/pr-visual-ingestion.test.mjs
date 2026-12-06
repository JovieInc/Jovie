import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('Avatar and enrichment transport uses functional checks and preserves UI capture', () => {
  const backend = [
    'apps/web/app/onboarding/actions/avatar.ts',
    'apps/web/lib/ai/tools/safe-fetch-public-html.ts',
    'apps/web/lib/ingestion/avatar/http-client.ts',
    'apps/web/lib/ingestion/avatar/network-safety.ts',
    'apps/web/lib/ingestion/flows/avatar-hosting.ts',
    'apps/web/lib/ingestion/safe-fetch.ts',
    'apps/web/lib/ingestion/strategies/base/fetch.ts',
  ];
  assert.equal(routeChangedFiles(backend).shouldReview, false);
  const ui = 'apps/web/lib/ingestion/avatar/Preview.tsx';
  assert.deepEqual(routeChangedFiles([...backend, ui]).missingCoverage, [
    { file: ui, reason: 'unsupported-surface' },
  ]);
});
