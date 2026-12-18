import assert from 'node:assert/strict';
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

test('a real UI page next to a privacy path still requires capture', () => {
  const page = 'apps/web/app/app/(shell)/settings/page.tsx';
  const mixed = routeChangedFiles([
    'apps/web/app/api/account/delete/route.ts',
    'apps/web/lib/sentry/scrub-event.ts',
    page,
  ]);
  assert.equal(mixed.shouldReview, true);
  assert.deepEqual(mixed.missingCoverage, [
    { file: page, reason: 'unsupported-surface' },
  ]);
});
