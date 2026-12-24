import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('the import graph photographs a file on a screen that reaches it', () => {
  const file = 'apps/web/components/features/admin/leads/LeadPipelineKpis.tsx';
  assert.deepEqual(routeChangedFiles([file]), {
    shouldReview: true,
    routes: ['/app/admin/growth'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});

test('a file only admin pages import is photographed on its story, not the locked page', () => {
  for (const [file, story] of [
    [
      'ops/registry/spend.json',
      'admin-capacity-board-states--long-content-aliases',
    ],
    [
      'apps/web/app/app/(shell)/admin/actions.ts',
      'features-admin-customerrecovery-customerrecoverypanel-states--long-content',
    ],
  ]) {
    assert.deepEqual(routeChangedFiles([file]).routes, [
      `/iframe.html?id=${story}&viewMode=story`,
    ]);
  }
});

test('a loading boundary is photographed on its static route, not the homepage', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/app/(auth)/signin/loading.tsx']).routes,
    ['/signin']
  );
});

test('the graph never photographs a development-only page the capture build 404s', () => {
  const routes = routeChangedFiles([
    'apps/web/components/site/MarketingChrome.css',
  ]).routes;
  assert.ok(routes.length > 0);
  assert.ok(
    routes.every(route => !route.startsWith('/exp/')),
    routes.join()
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
