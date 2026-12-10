import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getEntitlementCapabilityId,
  getProductCapability,
} from '@/data/product-truth/registry';
import { requireClaim } from '@/lib/billing/offer/claims';
import type { PriceLockView } from '@/lib/billing/price-lock-view';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';
import type { NudgeState } from '@/lib/queries/usePlanGate';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const mocks = vi.hoisted(() => ({
  nudgeState: 'never_trialed' as NudgeState,
  isError: false,
  isLoading: false,
  priceLock: null as PriceLockView | null,
  onUpgrade: vi.fn(),
}));

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({
    children,
    context,
  }: {
    children: ReactNode;
    context: { capability: string };
  }) => (
    <button
      type='button'
      onClick={mocks.onUpgrade}
      data-capability={context.capability}
    >
      {children}
    </button>
  ),
}));

vi.mock('@/lib/queries/usePlanGate', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/queries/usePlanGate')
  >('@/lib/queries/usePlanGate');
  return {
    ...actual,
    usePlanGate: () => ({
      nudgeState: mocks.nudgeState,
      plan: mocks.isLoading ? null : 'free',
      isError: mocks.isError,
      isLoading: mocks.isLoading,
    }),
  };
});

vi.mock('@/lib/queries/usePricingOptionsQuery', () => ({
  usePricingOptionsQuery: () => ({ data: { priceLock: mocks.priceLock } }),
}));

import { SmartLinkGateBanner } from './SmartLinkGateBanner';

afterEach(() => {
  globalThis.sessionStorage.clear();
  mocks.isError = false;
  mocks.isLoading = false;
  mocks.priceLock = null;
});

describe('SmartLinkGateBanner certificate', () => {
  it('attaches upgrade intent to a certified entitlement that paying unlocks', () => {
    mocks.nudgeState = 'never_trialed';
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={1} />);

    const entitlement = 'canAccessFutureReleases';
    expect(
      screen.getByRole('button', { name: 'Upgrade to Artist Presence' })
    ).toHaveAttribute('data-capability', entitlement);
    expect(
      getProductCapability(getEntitlementCapabilityId(entitlement))
    ).toMatchObject({
      publication: 'public',
      marketing: { proofAuthorized: true },
    });
    expect(ENTITLEMENT_REGISTRY.free.booleans[entitlement]).toBe(false);
    expect(ENTITLEMENT_REGISTRY.pro.booleans[entitlement]).toBe(true);
    expect(ENTITLEMENT_REGISTRY.trial.booleans[entitlement]).toBe(true);
  });

  it('shows the real release count, recurring offer, and a free continuation that does not start checkout', async () => {
    mocks.nudgeState = 'never_trialed';
    mocks.onUpgrade.mockClear();
    const user = userEvent.setup();
    const prompt = (
      <SmartLinkGateBanner
        mode='unreleased'
        unreleasedCount={2}
        upcomingReleaseTitle='Skyline Dreams'
      />
    );
    const { unmount } = render(prompt);

    expect(screen.getByText('You have 2 upcoming releases')).toBeVisible();
    expect(screen.getByText('Skyline Dreams')).toBeVisible();
    expect(screen.getByText(requireClaim('price.pro'))).toBeVisible();
    expect(
      screen.getByText('Your released smart links stay live.')
    ).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: 'Continue With Free' })
    );
    expect(screen.queryByRole('button', { name: /upgrade/i })).toBeNull();
    expect(mocks.onUpgrade).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByText('Your released smart links stay live.')
      ).toHaveFocus()
    );

    unmount();
    render(prompt);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it.each<NudgeState>([
    'trial_honeymoon',
    'trial_late',
    'trial_last_day',
    'pro_paid',
    'max_paid',
  ])('suppresses the upgrade prompt during %s', state => {
    mocks.nudgeState = state;
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('reserves the upcoming release notice while billing is being verified', () => {
    mocks.nudgeState = 'never_trialed';
    mocks.isLoading = true;
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);
    expect(
      screen.getByRole('status', { name: 'Checking Subscription Availability' })
    ).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('does not present a paid fix for unverifiable billing', () => {
    mocks.nudgeState = 'never_trialed';
    mocks.isError = true;
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('shows the assigned recurring price, not the public price, for a locked offer', () => {
    mocks.nudgeState = 'never_trialed';
    mocks.priceLock = {
      locked: true,
      priceVersionId: 'legacy',
      lockedAt: '2026-11-10',
      month: {
        priceId: 'price_legacy',
        amountCents: 1900,
        interval: 'month',
        currency: 'usd',
      },
      year: null,
    };
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);

    expect(screen.getByText(/your price is locked at \$19\/mo/i)).toBeVisible();
    expect(screen.queryByText(requireClaim('price.pro'))).toBeNull();
  });

  it('offers a support email link at the soft cap', async () => {
    mocks.nudgeState = 'never_trialed';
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
    mocks.nudgeState = 'never_trialed';
    mocks.onUpgrade.mockClear();
    const user = userEvent.setup();
    const { container } = render(
      <SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />
    );

    expect(
      screen.getByRole('complementary', { name: 'Smart Link Upgrade Prompt' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('You have 2 upcoming releases')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    await expectNoA11yViolations(container);

    await user.click(
      screen.getByRole('button', { name: 'Upgrade to Artist Presence' })
    );
    expect(mocks.onUpgrade).toHaveBeenCalledTimes(1);
  });

  it.each<[NudgeState, string, string]>([
    ['recently_lapsed', '1 upcoming release', 'Reclaim Artist Presence'],
    ['stale_lapsed', '1 upcoming release', 'Get Artist Presence'],
  ])('adapts the copy for %s', async (state, headline, cta) => {
    mocks.nudgeState = state;
    const { container } = render(
      <SmartLinkGateBanner mode='unreleased' unreleasedCount={1} />
    );

    expect(screen.getByText(headline)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: cta })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
