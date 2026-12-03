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

const serverFiles = [
  'apps/web/app/api/stripe/cancel/route.ts',
  'apps/web/app/api/stripe/checkout/route.ts',
  'apps/web/lib/stripe/checkout-return-origin.ts',
];

describe('Checkout server visual routing', () => {
  it('keeps JSON checkout creation and return-origin validation in functional checks', () => {
    expect(routeChangedFiles(serverFiles)).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  });

  it('still requires capture when the checkout offer component also changes', () => {
    const ui =
      'apps/web/components/features/onboarding/ChatProposeCheckoutCard.tsx';
    expect(routeChangedFiles([...serverFiles, ui])).toEqual(
      routeChangedFiles([ui])
    );
    expect(routeChangedFiles([ui]).shouldReview).toBe(true);
  });

  it('does not exempt an unreviewed neighboring Stripe source', () => {
    const file = 'apps/web/lib/stripe/checkout-presentation.ts';
    expect(routeChangedFiles([file])).toMatchObject({
      shouldReview: true,
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });
});

describe('Upgrade reminder visual routing', () => {
  it('captures both emails and their confirmation page without routing the delivery worker', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/email/jobs/trial-reminder.ts',
        'apps/web/lib/ingestion/processor.ts',
        'apps/web/lib/billing/offer/claims.ts',
        'apps/web/lib/email/templates/trial-reminder.ts',
        'apps/web/app/api/unsubscribe/recovery/route.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: [
        '/renders/upgrade-reminders/day-10',
        '/renders/upgrade-reminders/day-13',
        '/renders/upgrade-reminders/unsubscribe',
      ],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
