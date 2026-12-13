import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('resolver evidence matching is non-rendering without exempting neighboring UI', () => {
  const files = [
    'apps/web/lib/music-resolver/in-house-contracts.ts',
    'apps/web/lib/music-resolver/in-house-sources.ts',
    'apps/web/lib/music-resolver/in-house.ts',
    'apps/web/lib/music-resolver/match-confidence.ts',
    'apps/web/lib/music-resolver/track-name-match.ts',
    'apps/web/lib/music-resolver/version-classifier.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/music-resolver/ResolverPreview.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});
