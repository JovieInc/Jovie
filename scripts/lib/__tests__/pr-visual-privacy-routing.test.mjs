import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const SKIPPED = {
  shouldReview: false,
  routes: [],
  reason: 'no-ui-change',
  review_status: 'skipped',
};

test('account erasure and export handlers are non-rendering', () => {
  const files = [
    'apps/web/app/api/account/delete/erasure.ts',
    'apps/web/app/api/account/delete/route.ts',
    'apps/web/app/api/account/export/route.ts',
    'apps/web/tests/unit/api/account/delete-route.test.ts',
    'apps/web/tests/unit/api/account/export-route.test.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), SKIPPED);
});

test('sentry scrubbing and config are non-rendering', () => {
  const files = [
    'apps/web/lib/sentry/config.ts',
    'apps/web/lib/sentry/redact-sensitive.ts',
    'apps/web/lib/sentry/scrub-event.ts',
    'apps/web/tests/unit/lib/sentry/redact-sensitive.test.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), SKIPPED);
});

test('share access, client address and mobile account answers are non-rendering', () => {
  const files = [
    'apps/web/app/actions/spotify.ts',
    'apps/web/app/api/library/share-drops/[token]/unlock/route.ts',
    'apps/web/app/api/mobile/v1/audience/highlights/route.ts',
    'apps/web/app/api/mobile/v1/me/route.ts',
    'apps/web/lib/audit/ingest.ts',
    'apps/web/lib/library-share/access-cookie.ts',
    'apps/web/lib/library-share/access.ts',
    'apps/web/lib/library-share/service.ts',
    'apps/web/lib/library-share/types.ts',
    'apps/web/lib/rider/access.server.ts',
    'apps/web/lib/security/signed-envelope.server.ts',
    'apps/web/lib/utils/ip-extraction.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), SKIPPED);
  for (const file of files) assert.ok(existsSync(file), file);
});

test('cover ownership, address purge and spend rule are non-rendering', () => {
  const files = [
    'apps/web/app/api/chat/album-art/apply/route.ts',
    'apps/web/app/api/chat/album-art/create-release-and-apply/route.ts',
    'apps/web/app/api/cron/purge-pixel-ips/route.ts',
    'apps/web/lib/ovie/spend-preflight.ts',
    'apps/web/lib/analytics/data-retention.ts',
    'apps/web/lib/services/album-art/apply.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), SKIPPED);
  for (const file of files) assert.ok(existsSync(file), file);
});

test('a drop surface next to its access code still requires capture', () => {
  const plan = routeChangedFiles([
    'apps/web/lib/library-share/access.ts',
    'apps/web/components/features/library-share/LibraryShareDropSurface.tsx',
  ]);
  assert.equal(plan.shouldReview, true);
});

test('a real UI page next to a privacy path still requires capture', () => {
  const page = 'apps/web/app/app/(shell)/settings/page.tsx';
  const mixed = routeChangedFiles([
    'apps/web/app/api/account/delete/route.ts',
    'apps/web/lib/sentry/scrub-event.ts',
    page,
  ]);
  assert.equal(mixed.shouldReview, true);
  assert.deepEqual(mixed.routes, ['/app/settings/account']);
  assert.equal(mixed.missingCoverage, undefined);
});
