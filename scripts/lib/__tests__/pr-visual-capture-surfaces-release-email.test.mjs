import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('release email server files', () => {
  it('release email crons and the cap draw nothing; a page beside them still does', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/api/cron/send-release-notifications/route.ts',
        'apps/web/lib/notifications/release-email-cap.ts',
      ])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
    expect(
      routeChangedFiles([
        'apps/web/lib/notifications/release-email-cap.ts',
        'apps/web/app/(admin)/page.tsx',
      ]).missingCoverage
    ).toEqual([
      { file: 'apps/web/app/(admin)/page.tsx', reason: 'unsupported-surface' },
    ]);
  });
});
