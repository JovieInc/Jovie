import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('creator API changes capture the rendered profile read failure', () => {
  const creatorApi = 'apps/web/app/api/creator/route.ts';
  const profilePage = 'apps/web/app/[username]/page.tsx';
  const errorStory =
    '/iframe.html?id=features-creator-creatorprofile-states--error-load-failed&viewMode=story';

  const plan = routeChangedFiles([creatorApi]);
  assert.equal(plan.shouldReview, true);
  assert.deepEqual(plan.routes, [errorStory]);
  assert.equal(plan.missingCoverage, undefined);

  const combinedPlan = routeChangedFiles([profilePage, creatorApi]);
  assert.deepEqual(combinedPlan.routes, [
    '/demo/showcase/public-profile',
    errorStory,
  ]);
  assert.equal(combinedPlan.missingCoverage, undefined);
});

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

test('route error recovery cards resolve to their own composed state story', () => {
  // TIM-216: the recovery cards paint, so a home capture hides the diff the PR
  // asks a reviewer to judge; the exact state story carries it instead.
  const recovery = [
    'apps/web/lib/errors/capture.ts',
    'apps/web/lib/errors/deployment-skew.ts',
    'apps/web/lib/hooks/useChunkErrorHandler.ts',
  ];
  assert.deepEqual(routeChangedFiles(recovery), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const plan = routeChangedFiles([
    'apps/web/components/organisms/ErrorBoundary.tsx',
    'apps/web/components/features/feedback/ErrorDetails.tsx',
    ...recovery,
  ]);
  assert.deepEqual(plan.routes, [
    '/iframe.html?id=features-feedback-errordetails-states--error-with-digest&viewMode=story',
    '/iframe.html?id=organisms-errorboundary-states--error-retry&viewMode=story',
  ]);
  assert.equal(plan.missingCoverage, undefined);
  assert.equal(plan.review_status, 'advisory');
});
