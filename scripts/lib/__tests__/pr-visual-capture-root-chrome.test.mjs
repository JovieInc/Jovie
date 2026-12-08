import assert from 'node:assert/strict';
import { test } from 'vitest';
import { CLAIM_CAPTURE_ROUTE } from '../../../.github/scripts/pr-visual-capture-root-chrome.mjs';
import {
  AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  PUBLIC_HOME_CAPTURE_ROUTE,
  routeChangedFiles,
} from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const ROOT_CHROME = [
  PUBLIC_HOME_CAPTURE_ROUTE,
  AUTHENTICATED_CHAT_CAPTURE_ROUTE,
];

for (const [file, routes] of [
  ['apps/web/app/layout.tsx', ROOT_CHROME],
  ['apps/web/lib/demo-recording.ts', [...ROOT_CHROME, CLAIM_CAPTURE_ROUTE]],
  ['apps/web/app/claim/page.tsx', [CLAIM_CAPTURE_ROUTE]],
]) {
  test(`routes ${file} to the surfaces its root chrome paints`, () => {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: true,
      routes: [...routes].sort((a, b) => a.localeCompare(b)),
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
}

test('the dev toolbar removal routes to captures with no missing coverage', () => {
  const route = routeChangedFiles([
    'apps/web/app/layout.tsx',
    'apps/web/app/claim/page.tsx',
    'apps/web/app/hud/page.tsx',
    'apps/web/app/api/dev/clear-session/route.ts',
    'apps/web/lib/demo-recording.ts',
    'apps/web/lib/ovie/home/home-ready-timing.ts',
    'apps/web/components/features/admin/OperationalControlPanel.tsx',
    'apps/web/components/features/dev/DevToolbar.tsx',
    'apps/web/components/features/dev/DevToolbarGate.tsx',
    'apps/web/components/features/dev/DevToolbarRows.tsx',
    'apps/web/components/features/dev/FlagBadgeContext.tsx',
  ]);
  assert.equal(route.missingCoverage, undefined);
  assert.deepEqual(
    route.routes,
    [...ROOT_CHROME, CLAIM_CAPTURE_ROUTE].sort((a, b) => a.localeCompare(b))
  );
});

test('captures the profile brief and public chrome for a profile brief move', () => {
  const files = [
    'apps/web/app/(marketing)/ai/page.tsx',
    'apps/web/app/(marketing)/profile-personalization/page.tsx',
    'apps/web/lib/content-records/site-chrome.ts',
    'apps/web/lib/seo/page-certification.ts',
  ];

  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: true,
    routes: ['/', '/profile-personalization'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});

test('other app pages still report missing coverage', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/app/some-new-page/page.tsx']).missingCoverage,
    [
      {
        file: 'apps/web/app/some-new-page/page.tsx',
        reason: 'unsupported-surface',
      },
    ]
  );
});
