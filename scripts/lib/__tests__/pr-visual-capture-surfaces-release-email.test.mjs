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

describe('email suppression visual routing', () => {
  it('bounce handling and suppression rows draw nothing; a neighbor still needs evidence', () => {
    const files = [
      'apps/web/app/api/webhooks/resend/event-effects.ts',
      'apps/web/lib/notifications/suppression.ts',
    ];
    expect(routeChangedFiles(files)).toMatchObject({
      shouldReview: false,
      reason: 'no-ui-change',
    });
    const file = 'apps/web/lib/notifications/SuppressionPreview.tsx';
    expect(routeChangedFiles([...files, file])).toMatchObject({
      shouldReview: true,
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });
});

describe('switched-off plan promises', () => {
  it('skips the switch and offer sentences; the page that lists them still paints', () => {
    const data = [
      'apps/web/lib/billing/offer/claims.ts',
      'apps/web/lib/entitlements/delivery.ts',
    ];
    expect(routeChangedFiles(data)).toMatchObject({ shouldReview: false });
    expect(
      routeChangedFiles([
        ...data,
        'apps/web/lib/billing/public-pricing-features.ts',
      ])
    ).toMatchObject({ shouldReview: true, routes: ['/pricing'] });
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

describe('Today email visual routing', () => {
  it('uses functional evidence for email HTML and review tokens while still routing neighboring UI', () => {
    const emailFiles = [
      'apps/web/lib/content-universe/review-token.ts',
      'apps/web/lib/content-universe/today-email.ts',
    ];
    expect(routeChangedFiles(emailFiles)).toMatchObject({
      shouldReview: false,
      reason: 'no-ui-change',
    });

    const neighboringUi = 'apps/web/lib/content-universe/review-card.tsx';
    expect(routeChangedFiles([...emailFiles, neighboringUi])).toMatchObject({
      shouldReview: true,
      missingCoverage: [{ file: neighboringUi, reason: 'unsupported-surface' }],
    });
  });
});

describe('claim invite and recovery email visual routing', () => {
  const emailFiles = [
    'apps/web/lib/email/templates/claim-invite-followup.ts',
    'apps/web/lib/email/templates/claim-invite.ts',
    'apps/web/lib/recovery/ledger.ts',
    'apps/web/lib/recovery/registry.ts',
    'apps/web/lib/recovery/runner.ts',
    'apps/web/lib/recovery/server.ts',
  ];

  it('uses functional evidence for email templates and recovery approvals', () => {
    expect(routeChangedFiles(emailFiles)).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  });

  it('still requires evidence for a neighboring browser component', () => {
    const file = 'apps/web/lib/recovery/RecoveryPreview.tsx';
    expect(routeChangedFiles([...emailFiles, file])).toMatchObject({
      shouldReview: true,
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });
});

describe('signup admission visual routing (JOV-17805)', () => {
  const files = [
    'apps/web/components/features/onboarding/useOnboardingClaim.ts',
    'apps/web/lib/acquisition/eligibility-refresh.server.ts',
    'apps/web/lib/onboarding/claim-waitlist-receipt.ts',
    'apps/web/lib/waitlist/access-request.ts',
    'apps/web/app/waitlist/ReturningAdmissionCheck.tsx',
    'apps/web/lib/waitlist/cohort-learnings.ts',
    'apps/web/lib/waitlist/held-admission.ts',
  ];

  it('uses functional evidence for the decision; the claim screen still paints', () => {
    expect(routeChangedFiles(files)).toMatchObject({
      shouldReview: false,
      reason: 'no-ui-change',
    });
    const shell = 'apps/web/components/features/onboarding/OnboardingShell.tsx';
    expect(routeChangedFiles([...files, shell])).toEqual(
      routeChangedFiles([shell])
    );
    expect(routeChangedFiles([shell]).shouldReview).toBe(true);
  });
});
