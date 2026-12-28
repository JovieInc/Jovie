import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const checkout = await vi.hoisted(async () => {
  const { createUpgradeCheckoutFixture } = await import(
    '@/tests/fixtures/upgrade-checkout'
  );
  return createUpgradeCheckoutFixture();
});
vi.mock('@/lib/analytics', () => ({
  track: checkout.track,
  useFeatureFlag: () => true,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: checkout.push }),
}));
beforeEach(() => vi.clearAllMocks());

import { SmartLinkGateBanner } from './SmartLinkGateBanner';

describe('SmartLinkGateBanner certificate', () => {
  it('offers a support email link at the soft cap', async () => {
    const { container } = render(
      <SmartLinkGateBanner mode='soft-cap' releasedCount={124} softCap={100} />
    );

    expect(
      screen.getByRole('complementary', { name: 'Smart Link Limit Notice' })
    ).toBeInTheDocument();
    expect(screen.getByText('You have 124 smart links')).toBeInTheDocument();
    expect(
      screen.getByText('Need more than 100? Request a higher limit.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email support' })).toHaveAttribute(
      'href',
      'mailto:support@jov.ie?subject=Smart%20link%20limit%20increase%20request'
    );
    expect(screen.queryByRole('button')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('hands the unreleased prompt to the shared upgrade button', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />
    );

    expect(screen.getByText('Which music app people tap')).toBeVisible();
    expect(screen.getByText('First week of each release')).toBeVisible();
    // Free release pages already open early with their countdown.
    // Every plan downloads its emails too, so neither is offered as Pro.
    expect(container).not.toHaveTextContent(
      /countdown|before release|email|download/i
    );
    await expectNoA11yViolations(container);
    await user.click(screen.getByRole('button', { name: 'Get Pro' }));
    expect(checkout.push).toHaveBeenCalledWith(
      expect.stringMatching(/^\/onboarding\/checkout\?/)
    );
  });
});
