import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// Split from pr-visual-routing-boundaries.test.mjs to stay under the
// size-500 guard.

test('spotify all-skip verdict is data-only and neighboring UI still fails closed', () => {
  const files = [
    'apps/web/lib/discography/spotify-import-skip.ts',
    'apps/web/lib/discography/spotify-import.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const neighbor = 'apps/web/lib/discography/ReleaseGrid.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});
