import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

it('captures the public support fallback on /support', () => {
  expect(
    routeChangedFiles(['apps/web/app/(marketing)/support/SupportContent.tsx'], {
      fallback: false,
    })
  ).toEqual({
    shouldReview: true,
    routes: ['/support'],
    reason: 'ui-change',
    review_status: 'advisory',
  });
});

it('captures the About mailbox on its public route', () => {
  for (const file of [
    'apps/web/app/(marketing)/about/page.tsx',
    'apps/web/components/organisms/AboutPageContent.stories.tsx',
  ]) {
    expect(routeChangedFiles([file], { fallback: false })).toEqual({
      shouldReview: true,
      routes: ['/about'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

describe('Pay marketing capture routing', () => {
  it('routes PayLanding changes to /pay (JOV-17137)', () => {
    expect(
      routeChangedFiles(['apps/web/components/features/pay/PayLanding.tsx'])
    ).toEqual({
      shouldReview: true,
      routes: ['/pay'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
