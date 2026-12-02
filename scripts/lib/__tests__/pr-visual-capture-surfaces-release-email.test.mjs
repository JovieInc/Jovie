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

it('keeps merch outcome data in functional checks and requires capture for chat presentation', () => {
  const files = [
    'apps/web/lib/chat/tool-output-cap.ts',
    'apps/web/lib/eval/turn-outcome.ts',
    'apps/web/lib/eval/turn-outcome.test.ts',
  ];
  expect(routeChangedFiles(files)).toMatchObject({
    shouldReview: false,
    reason: 'no-ui-change',
  });

  const presentation = 'apps/web/lib/chat/tool-ui-registry.ts';
  const capture = routeChangedFiles([...files, presentation]);
  expect(capture).toEqual(routeChangedFiles([presentation]));
  expect(capture).toMatchObject({
    shouldReview: true,
    routes: ['/app/chat'],
    missingCoverage: [
      {
        file: presentation,
        reason: 'missing-state-producer',
        requiredState: 'chat-tool-result',
      },
    ],
  });
});
