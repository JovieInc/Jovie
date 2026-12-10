import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('audience redirect stubs and feed data route to Contacts or skip capture', () => {
  for (const file of [
    'apps/web/app/app/(shell)/audience/page.tsx',
    'apps/web/app/app/(shell)/dashboard/audience/page.tsx',
  ]) {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: true,
      routes: ['/app/contacts'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }

  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/audience/loading.tsx',
      'apps/web/app/api/dashboard/activity/recent/route.ts',
      'apps/web/lib/activity/jovie-work-feed.ts',
    ]),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    }
  );

  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/organisms/LiquidGlassMenu.stories.tsx',
    ]).routes,
    [
      '/iframe.html?id=dashboard-organisms-liquidglassmenu--collapsed&viewMode=story',
    ]
  );

  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/organisms/SettingsPaySection.tsx',
    ]).routes,
    [
      '/iframe.html?id=dashboard-organisms-settingspaysection--active&viewMode=story',
    ]
  );
});
