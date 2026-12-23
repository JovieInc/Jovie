import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { RELEASE_FIXTURE_CAPTURE_FILES } from './fixtures/release-fixture-capture-files.mjs';
import { UNMAPPED_SURFACE } from './fixtures/unrouted-paths.mjs';

// Changed files that map to a rendered page the capture can open: global
// styles, the signed-in shell chrome and signed-in workspace pages. Unsupported
// and non-rendering inputs are also covered in pr-visual-routing-boundaries.test.mjs.

test('captures public pricing when either feature copy source changes', () => {
  for (const file of [
    'apps/web/lib/billing/offer-truth.ts',
    'apps/web/lib/billing/public-pricing-features.ts',
    'apps/web/lib/entitlements/registry.ts',
  ]) {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: true,
      routes: ['/pricing'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

test('public metadata cache paths preserve the release OG capture route', () => {
  const cacheFiles = [
    'apps/web/app/api/featured-creators/route.ts',
    'apps/web/app/api/revalidate/featured-creators/route.ts',
    'apps/web/app/api/share/story/blog/route.tsx',
    'apps/web/app/api/share/story/playlist/route.tsx',
    'apps/web/app/api/share/story/release/route.tsx',
    'apps/web/app/sitemap.ts',
    'apps/web/lib/cache/index.ts',
    'apps/web/lib/cache/tags.ts',
    'apps/web/lib/featured-creators.ts',
    'apps/web/lib/share/og-image-metadata.ts',
  ];
  const ogImage = 'apps/web/app/[username]/[slug]/opengraph-image/route.tsx';
  const originalRoute = routeChangedFiles([ogImage]);
  assert.equal(originalRoute.shouldReview, true);
  assert.deepEqual(routeChangedFiles([...cacheFiles, ogImage]), originalRoute);

  const unknown = 'apps/web/app/api/share/story/new-image/route.tsx';
  assert.deepEqual(
    routeChangedFiles([...cacheFiles, unknown]).missingCoverage,
    [{ file: unknown, reason: 'unsupported-surface' }]
  );
});

test('extension JSON routes and helpers are non-rendering, but adjacent web surfaces are not', () => {
  const backend = [
    'apps/web/app/api/extension/action-log/route.ts',
    'apps/web/app/api/extension/actions/fill-preview/route.ts',
    'apps/web/app/api/extension/session/status/route.ts',
    'apps/web/lib/extensions/http.ts',
    'apps/web/lib/extensions/page-url.ts',
  ];
  assert.deepEqual(routeChangedFiles(backend), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  for (const file of [
    'apps/web/app/api/extension/another/route.ts',
    'apps/web/app/extension/page.tsx',
    'apps/web/lib/extensions/Preview.tsx',
  ]) {
    assert.deepEqual(routeChangedFiles([...backend, file]), {
      shouldReview: true,
      routes: [],
      reason: 'ui-change',
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  }
});

test('distributor coverage metadata preserves homepage capture without requiring its own route', () => {
  const fixture = 'apps/web/lib/dsp-coverage/distributor-stores.json';
  const homepage = 'apps/web/data/homepageEditorialCopy.ts';
  const routing = routeChangedFiles([homepage, fixture]);
  assert.deepEqual(routing, routeChangedFiles([homepage]));
  assert.deepEqual(routing.routes, ['/']);
  assert.equal(routing.missingCoverage, undefined);

  const neighbor = 'apps/web/lib/dsp-coverage/presentation.ts';
  assert.deepEqual(
    routeChangedFiles([homepage, fixture, neighbor]).missingCoverage,
    [{ file: neighbor, reason: 'unsupported-surface' }]
  );
});

test('document comment anchor logic has no rendered surface and leaves neighboring UI unsupported', () => {
  const files = [
    'apps/web/lib/creator-documents/comment-anchor.ts',
    'apps/web/lib/creator-documents/comment-anchor.test.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const renderedPage =
    'apps/web/components/features/library/library-catalog-columns.tsx';
  assert.deepEqual(
    routeChangedFiles([...files, renderedPage]),
    routeChangedFiles([renderedPage])
  );

  const neighbor = 'apps/web/lib/creator-documents/CommentThread.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('the standalone /you seed adapter does not require rendered evidence', () => {
  const files = [
    'apps/web/lib/synthetic/you-proof-db-store.ts',
    'apps/web/lib/synthetic/you-proof.test.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const neighbor = 'apps/web/lib/synthetic/ProofPreview.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('public agent discovery captures the rendered API guides only', () => {
  const machineOnly = [
    'apps/web/app/llms-full.txt/route.ts',
    'apps/web/app/llms.txt/route.ts',
    'apps/web/lib/agent/site-llms-guidance.ts',
    'apps/web/lib/rate-limit/utils.ts',
  ];
  assert.deepEqual(routeChangedFiles(machineOnly), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const contract = 'apps/web/lib/api/v1/contract.ts';
  assert.deepEqual(routeChangedFiles([...machineOnly, contract]), {
    shouldReview: true,
    routes: ['/api-versioning', '/developers'],
    reason: 'ui-change',
    review_status: 'advisory',
  });

  const unknown = 'apps/web/lib/rate-limit/RateLimitNotice.tsx';
  assert.deepEqual(
    routeChangedFiles([...machineOnly, unknown]).missingCoverage,
    [{ file: unknown, reason: 'unsupported-surface' }]
  );
});

test('release state banners capture the signed-in releases page', () => {
  const banner =
    'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseStateBanners';
  const expected = {
    shouldReview: true,
    routes: ['/app/library?view=releases'],
    reason: 'ui-change',
    review_status: 'advisory',
  };
  assert.deepEqual(
    routeChangedFiles([`${banner}.tsx`, `${banner}.test.tsx`]),
    expected
  );
  assert.deepEqual(routeChangedFiles([`${banner}.stories.tsx`]), expected);
});

test('release alias retirement captures the live Library matrix', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboard/releases/page.tsx',
      'apps/web/app/app/(shell)/dashboard/releases/[releaseId]/tasks/page.tsx',
      'apps/web/app/app/(shell)/releases/loading.tsx',
      'apps/web/lib/routing/legacy-release-redirects.js',
    ]),
    {
      shouldReview: true,
      routes: ['/app/library?view=releases'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('the shared toolbar search captures the real Work toolbar', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/organisms/table/molecules/PageToolbarSlots.tsx',
      'apps/web/components/organisms/table/molecules/PageToolbarSlots.test.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/renders/surfaces/library-work'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('people-table consumers require their actual loaded and loading presentations', () => {
  const root = 'apps/web/components/features/dashboard/organisms/';
  for (const [file, routes] of [
    [
      'contacts-table/ContactsTable.tsx',
      ['/app/contacts', '/demo/audience?capture=contacts-loading'],
    ],
    [
      'contacts-table/ContactsTableSkeleton.tsx',
      ['/demo/audience?capture=contacts-skeleton'],
    ],
    [
      'dashboard-audience-table/DashboardAudienceTableUnified.tsx',
      ['/demo/audience?capture=crm'],
    ],
    [
      'dashboard-audience-table/AudienceTableLoadingShell.tsx',
      ['/demo/audience?capture=loading'],
    ],
  ]) {
    assert.deepEqual(routeChangedFiles([root + file]), {
      shouldReview: true,
      routes,
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

test('the customer sidebar captures its actual populated Contacts workspace', () => {
  for (const file of [
    'apps/web/components/organisms/UnifiedSidebar.tsx',
    'apps/web/components/organisms/UnifiedSidebar.stories.tsx',
  ]) {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: true,
      routes: ['/app/contacts'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

test('global style sources capture the public home and the loaded app shell', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/globals.css',
      'apps/web/lib/brand/tokens.ts',
    ]),
    {
      shouldReview: true,
      routes: ['/', '/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('DashboardNav chrome uses the existing authenticated loaded shell producer', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx',
      'apps/web/app/api/chat/confirm-edit/route.ts',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('dashboard nav rows use the authenticated loaded shell producer', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/InboxAttentionLink.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('the streamed shell requires its loaded producer alongside Contacts coverage', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/DashboardShellContent.tsx',
      'apps/web/app/app/(shell)/DashboardShellContent.test.tsx',
      'apps/web/components/features/dashboard/dashboard-nav/navigation-state.ts',
      'packages/ui/atoms/segment-control.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat', '/app/contacts', '/app/tasks'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/DashboardShellContent.tsx',
      'apps/web/app/app/(shell)/DashboardShellContent.test-helpers.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat', '/app/tasks'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  const neighbor = 'apps/web/app/app/(shell)/UnknownShellPanel.tsx';
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('the dashboards list captures its own signed-in page', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboards/page.tsx',
      'apps/web/components/features/views/DashboardsTable.tsx',
      'apps/web/components/features/views/DashboardsTable.stories.tsx',
      'apps/web/components/features/views/DashboardsTable.test.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/dashboards'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  const neighbor = UNMAPPED_SURFACE; // permanently unrouted, see fixtures
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('the marketing-page content record captures the public home', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/content-records/marketing-page.ts']),
    {
      shouldReview: true,
      routes: ['/'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('released smartlink components capture the reserved release fixture', () => {
  const files = RELEASE_FIXTURE_CAPTURE_FILES;
  for (const input of [...files.map(file => [file]), files]) {
    assert.deepEqual(routeChangedFiles(input), {
      shouldReview: true,
      routes: ['/jovie-screen-fixture/screen-cert-release'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

test('claim footer changes capture the public profile and smart link fixtures', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/molecules/FooterBranding.tsx',
      'apps/web/components/features/release/SmartLinkPagePrimitives.tsx',
      'apps/web/lib/growth/loop-links.ts',
    ]),
    {
      shouldReview: true,
      routes: [
        '/demo/showcase/public-profile',
        '/jovie-screen-fixture/screen-cert-release',
      ],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('background catalog reads require the loaded authenticated chat capture', () => {
  for (const file of [
    'apps/web/app/app/(shell)/dashboard/tour-dates/actions.ts',
    'apps/web/lib/queries/prefetch-dashboard.ts',
    'apps/web/lib/queries/useEventsQuery.ts',
    'apps/web/lib/queries/useReleaseEntityQuery.ts',
    'apps/web/lib/queries/useReleasesQuery.ts',
    'apps/web/lib/releases/release-matrix-loader.ts',
    'apps/web/lib/tour-dates/active-profile.ts',
    'apps/web/lib/tour-dates/queries.ts',
  ]) {
    assert.deepEqual(
      routeChangedFiles([file]),
      {
        shouldReview: true,
        routes: ['/app/chat'],
        reason: 'ui-change',
        review_status: 'advisory',
      },
      file
    );
  }
});

test('audio matching and ISRC parsing are non-rendering and neighboring UI still fails closed', () => {
  const files = [
    'apps/web/lib/audio/match-audio-upload.ts',
    'apps/web/lib/smart-link-mvp/parse-input.ts',
    'apps/web/lib/youtube-library/isrc.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const neighbor = 'apps/web/lib/audio/AudioPreview.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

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

test('homepage artboard revisions are non-rendering and neighboring UI still fails closed', () => {
  const contract = 'apps/web/lib/artboards/homepage-hero.ts';
  const preview = 'apps/web/lib/artboards/HomepageHeroPreview.tsx';

  assert.deepEqual(routeChangedFiles([contract]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  assert.deepEqual(routeChangedFiles([contract, preview]).missingCoverage, [
    { file: preview, reason: 'unsupported-surface' },
  ]);
});

const policyFiles = [
  'apps/web/lib/render-rights/publish-policy.ts',
  'apps/web/lib/render-rights/publish-policy.test.ts',
];

test('the render rights policy does not produce a visual surface', () => {
  assert.deepEqual(routeChangedFiles(policyFiles), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('an unknown UI file beside the render rights policy still fails closed', () => {
  const file = 'apps/web/lib/render-rights/ReleasePreview.tsx';
  const routing = routeChangedFiles([...policyFiles, file]);
  assert.equal(routing.shouldReview, true);
  assert.deepEqual(routing.missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});

test('the import graph photographs a file on a screen that reaches it', () => {
  const file = 'apps/web/components/features/admin/ActivityTableUnified.tsx';
  assert.deepEqual(routeChangedFiles([file]), {
    shouldReview: true,
    routes: ['/app/admin/activity'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});

test('a loading boundary is photographed on its static route, not the homepage', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/app/(auth)/signin/loading.tsx']).routes,
    ['/signin']
  );
});

test('a route handler is not a screen and is not sent to one', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/(marketing)/changelog/feed.json/route.ts',
    ]),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-rendering-surface',
      review_status: 'skipped',
    }
  );
});

test('a renderable component no page or story reaches stays a gap', () => {
  const file = 'apps/web/lib/share/story-layout.tsx';
  assert.deepEqual(routeChangedFiles([file]).missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});

test('the graph never sends a file to more than three screens', () => {
  assert.ok(
    routeChangedFiles(['apps/web/lib/analytics.ts']).routes.length <= 3
  );
});
