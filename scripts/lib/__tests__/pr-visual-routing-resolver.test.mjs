import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { resolveStoryCaptureRoute } from '../../../.github/scripts/pr-visual-story-capture-resolve.mjs';

test('jury capture inputs share one content stress story without covering other jury files', () => {
  const directory = 'apps/web/lib/agent-os/design-taste-jury';
  const rendering = ['change-aware', 'content-fixture'].map(
    name => `${directory}/${name}.ts`
  );
  const metadata = [`${directory}/rubric.ts`, `${directory}/types.ts`];
  const inputs = [...rendering, ...metadata];
  const route =
    '/iframe.html?id=design-system-content-stress--matrix&viewMode=story';
  for (const file of inputs) {
    assert.equal(resolveStoryCaptureRoute(file), route);
  }
  for (const file of metadata) {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  }
  for (const files of [...rendering.map(input => [input]), rendering, inputs]) {
    const plan = routeChangedFiles(files);
    assert.deepEqual(plan.routes, [route]);
    assert.equal(plan.missingCoverage, undefined);
  }
  const sibling = `${directory}/issue-filing.ts`;
  assert.deepEqual(routeChangedFiles([...inputs, sibling]).missingCoverage, [
    { file: sibling, reason: 'unsupported-surface' },
  ]);
});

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
    'apps/web/lib/music-resolver/catalog-url-isrc.ts',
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

test('route error recovery keeps rendered evidence without opening the gate', () => {
  // TIM-216: the details card paints, so it resolves to its composed state
  // story; the Sentry dispatch, the stale-deployment predicates and the
  // chunk-error hook emit no markup.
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
    'apps/web/components/features/feedback/ErrorDetails.tsx',
    'apps/web/components/organisms/ErrorBoundary.tsx',
    ...recovery,
  ]);
  assert.deepEqual(plan.routes, [
    '/iframe.html?id=features-feedback-errordetails-states--error-with-digest&viewMode=story',
    '/iframe.html?id=organisms-errorboundary-states--partial-no-digest&viewMode=story',
  ]);
  assert.equal(plan.missingCoverage, undefined);
  assert.equal(plan.review_status, 'advisory');
});

test('the Work loader and its client are photographed on the library page', () => {
  const pageFiles = [
    'apps/web/app/app/(shell)/library/LibraryPageClient.tsx',
    'apps/web/app/app/(shell)/library/page.tsx',
  ];
  const story = 'apps/web/components/features/library/LibraryPage.stories.tsx';
  const plan = routeChangedFiles([...pageFiles, story]);
  assert.deepEqual(plan.routes, [
    '/iframe.html?id=features-library-librarypage--private-takes-arrived&viewMode=story',
  ]);
  assert.equal(plan.missingCoverage, undefined);

  assert.deepEqual(routeChangedFiles(pageFiles), {
    shouldReview: true,
    routes: ['/app/library'],
    reason: 'ui-change',
    review_status: 'advisory',
  });

  const unknown = [
    'apps/web/app/app/(shell)/unmapped/page.tsx',
    'apps/web/components/features/library/Unmapped.tsx',
  ];
  assert.deepEqual(
    routeChangedFiles([...pageFiles, story, ...unknown]).missingCoverage,
    unknown.map(file => ({ file, reason: 'unsupported-surface' }))
  );
});

test('the shell privacy boundary and session identity capture the loaded shell', () => {
  for (const { file, routes } of [
    {
      file: 'apps/web/app/app/(shell)/DashboardShellPrivacyBoundary.tsx',
      routes: ['/app/chat', '/app/tasks'],
    },
    { file: 'apps/web/lib/auth/cached.ts', routes: ['/app/chat'] },
  ]) {
    assert.deepEqual(
      routeChangedFiles([file]),
      {
        shouldReview: true,
        routes,
        reason: 'ui-change',
        review_status: 'advisory',
      },
      file
    );
  }
});

test('the shared public stage captures a profile and a smart link', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/organisms/public-surface/PublicSurfaceStage.tsx',
    ]).routes,
    [
      '/demo/showcase/public-profile',
      '/jovie-screen-fixture/screen-cert-release',
    ]
  );
});

test('the generated performance invariants pack has nothing to capture', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/lib/ovie/generated/performance-invariants-v1.json',
    ]),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    }
  );
  const sibling = routeChangedFiles([
    'apps/web/lib/ovie/generated/unlisted-generated-receipt.json',
  ]);
  assert.notEqual(sibling.reason, 'no-ui-change');
  const rendering = routeChangedFiles([
    'apps/web/lib/ovie/company-history/metric-chart.tsx',
  ]);
  assert.equal(rendering.shouldReview, true);
  assert.equal(rendering.reason, 'ui-change');
});
