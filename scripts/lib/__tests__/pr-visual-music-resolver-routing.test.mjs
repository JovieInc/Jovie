import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const resolveAndCreateFiles = [
  'apps/web/app/api/v1/music/resolve/route.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz-recording-url.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz-retry.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz.ts',
  'apps/web/lib/music-resolver/catalog-url-isrc.ts',
  'apps/web/lib/music-resolver/catalog-url.ts',
  'apps/web/lib/music-resolver/in-house-contracts.ts',
  'apps/web/lib/music-resolver/in-house-sources.ts',
  'apps/web/lib/music-resolver/in-house.ts',
  'apps/web/lib/music-resolver/public-read.ts',
  'apps/web/lib/music-resolver/public-schemas.ts',
  'apps/web/lib/music-resolver/smart-link.ts',
  'apps/web/lib/music-resolver/verified-catalog.ts',
  'apps/web/lib/resolver/entity-contract.ts',
  'apps/web/lib/smart-link-mvp/contract.ts',
  'apps/web/lib/smart-link-mvp/create-link.ts',
  'apps/web/lib/smart-link-mvp/parse-input.ts',
  'apps/web/lib/smart-link-mvp/resolve.ts',
  'apps/web/lib/smart-link-mvp/types.ts',
];

test('recognizes the JSON resolve and create paths as non-rendering', () => {
  assert.deepEqual(routeChangedFiles(resolveAndCreateFiles), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('still captures the public link page when a rendered route changes beside them', () => {
  const result = routeChangedFiles([
    ...resolveAndCreateFiles,
    'apps/web/app/l/[code]/page.tsx',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, [
    '/jovie-screen-fixture/screen-cert-release',
  ]);
});

test('fails closed for unregistered UI beside the resolver', () => {
  const file = 'apps/web/lib/music-resolver/ResolvePanel.tsx';
  const result = routeChangedFiles([...resolveAndCreateFiles, file]);
  assert.equal(result.shouldReview, true);
  assert.equal(result.review_status, 'unavailable');
  assert.deepEqual(result.missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});
