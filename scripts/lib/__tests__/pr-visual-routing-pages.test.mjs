import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// Changed files that map to a rendered page the capture can open: global
// styles, the signed-in shell chrome and signed-in workspace pages. Unsupported
// and non-rendering inputs stay in pr-visual-routing-boundaries.test.mjs.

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
  const neighbor = 'apps/web/components/features/views/ViewRenderer.tsx';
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

test('routes the demo profile fixture while Spotify cron and query code remain server-only', () => {
  const result = routeChangedFiles([
    'apps/web/components/features/demo/mock-dashboard-data.ts',
    'apps/web/lib/db/queries/analytics.ts',
    'apps/web/lib/discography/spotify-import-link-discovery.ts',
    'apps/web/lib/discography/spotify-import.ts',
    'apps/web/lib/discography/spotify-release-detection.ts',
    'apps/web/lib/spotify.ts',
    'apps/web/lib/spotify/catalog-batches.ts',
  ]);
  assert.deepEqual(result.routes, ['/demo/showcase/public-profile']);
  assert.equal(result.missingCoverage, undefined);
});
