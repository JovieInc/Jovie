import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsBillingSection } from '@/components/features/dashboard/organisms/SettingsBillingSection';
import { APP_ROUTES } from '@/constants/routes';
import { upgradeOfferHref } from '@/lib/billing/upgrade-offer-href';

const {
  billingQueryState,
  mutateMock,
  pushMock,
  refetchMock,
  portalPendingState,
  portalErrorState,
} = vi.hoisted(() => ({
  billingQueryState: {
    data: null as null | {
      isPro: boolean;
      plan: string | null;
      hasStripeCustomer: boolean;
      stripeSubscriptionId: string | null;
      stale: boolean;
      staleReason: string | null;
      trialEndsAt?: string | null;
    },
    isLoading: false,
    isError: false,
    isFetching: false,
  },
  mutateMock: vi.fn(),
  pushMock: vi.fn(),
  refetchMock: vi.fn(),
  portalPendingState: {
    isPending: false,
  },
  portalErrorState: {
    error: null as Error | null,
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock('@/lib/analytics', () => ({
  useFeatureFlag: () => false,
  track: vi.fn(),
}));
vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: () => ({ ...billingQueryState, refetch: refetchMock }),
  usePortalMutation: () => ({
    mutate: mutateMock,
    isPending: portalPendingState.isPending,
    error: portalErrorState.error,
  }),
}));

describe('SettingsBillingSection', () => {
  beforeEach(() => {
    billingQueryState.data = null;
    billingQueryState.isLoading = false;
    billingQueryState.isError = false;
    billingQueryState.isFetching = false;
    refetchMock.mockReset();
    portalPendingState.isPending = false;
    portalErrorState.error = null;
    mutateMock.mockReset();
    pushMock.mockReset();
  });

  it('never pairs a paid plan name with a Free badge when not entitled', () => {
    billingQueryState.data = {
      isPro: false,
      plan: 'pro',
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
      stale: false,
      staleReason: null,
    };

    render(<SettingsBillingSection />);

    expect(screen.getByText('Free plan')).toBeInTheDocument();
    expect(screen.queryByText(/Jovie Pro/)).not.toBeInTheDocument();
  });

  it('labels an active trial as a trial with its end date, never Free', () => {
    // Golden-path cert 2026-10-31 pm: "Jovie Pro Trial plan" carried a
    // "Free" badge and no end date.
    billingQueryState.data = {
      isPro: false,
      // The status API reports the effective plan: `free` for an unpaid trial.
      plan: 'free',
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
      stale: false,
      staleReason: null,
      trialEndsAt: '2026-11-03T10:38:56Z',
    };
    vi.setSystemTime(new Date('2026-10-31T18:00:00Z'));

    render(<SettingsBillingSection />);
    vi.useRealTimers();

    expect(screen.getByText('Jovie Pro Trial plan')).toBeInTheDocument();
    expect(
      screen.queryByText('Free', { selector: 'span' })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Your trial ends Nov 3/)).toBeInTheDocument();
  });

  it('offers Pro once the trial has ended', () => {
    billingQueryState.data = {
      isPro: false,
      plan: 'free',
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
      stale: false,
      staleReason: null,
      trialEndsAt: '2026-10-01T00:00:00Z',
    };

    render(<SettingsBillingSection />);

    expect(screen.getByText('Your trial ended Oct 1')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Get Pro' })).toBeEnabled();
  });

  it('does not present a failed plan lookup as a free subscription', async () => {
    billingQueryState.isError = true;

    render(<SettingsBillingSection />);

    expect(screen.getByText('Billing unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Free plan')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /get pro/i })
    ).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /retry billing/i }));
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(mutateMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('keeps a failed cached refresh unavailable until retry confirms the plan', async () => {
    let finishRetry!: () => void;
    refetchMock.mockReturnValue(
      new Promise<void>(resolve => {
        finishRetry = resolve;
      })
    );
    billingQueryState.data = {
      isPro: true,
      plan: 'pro',
      hasStripeCustomer: true,
      stripeSubscriptionId: 'sub_123',
      stale: false,
      staleReason: null,
    };
    billingQueryState.isError = true;
    const { rerender } = render(<SettingsBillingSection />);
    const retry = screen.getByRole('button', { name: /retry billing/i });
    retry.focus();
    fireEvent.click(retry);
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /manage in stripe/i })
    ).not.toBeInTheDocument();

    billingQueryState.isFetching = true;
    rerender(<SettingsBillingSection />);
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).not.toBeDisabled();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    expect(retry).toHaveFocus();
    fireEvent.click(retry);
    expect(refetchMock).toHaveBeenCalledTimes(1);

    billingQueryState.isError = false;
    billingQueryState.isFetching = false;
    await act(async () => finishRetry());
    rerender(<SettingsBillingSection />);
    const manage = screen.getByRole('button', { name: /manage in stripe/i });
    expect(manage).toBe(retry);
    expect(manage).toHaveFocus();
    expect(screen.getByText('Jovie Pro plan')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('renders the active plan summary with Stripe management access', () => {
    billingQueryState.data = {
      isPro: true,
      plan: 'pro',
      hasStripeCustomer: true,
      stripeSubscriptionId: 'sub_123',
      stale: false,
      staleReason: null,
    };

    render(<SettingsBillingSection />);

    expect(screen.getByText('Jovie Pro plan')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Receipts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeEnabled();
    const manage = screen.getByRole('button', { name: /manage in stripe/i });
    expect(manage.closest('[data-settings-panel-body]')).not.toBeNull();
    expect(manage.closest('.px-4')).toBeNull();
  });

  it('keeps receipts in the portal and still sells Pro to a Stripe customer with no plan', () => {
    billingQueryState.data = {
      isPro: false,
      plan: null,
      hasStripeCustomer: true,
      stripeSubscriptionId: null,
      stale: false,
      staleReason: null,
    };

    render(<SettingsBillingSection />);

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(mutateMock).toHaveBeenCalledTimes(1);
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /get pro/i }));
    expect(pushMock).toHaveBeenCalledWith(
      upgradeOfferHref(APP_ROUTES.SETTINGS_BILLING)
    );
    expect(mutateMock).toHaveBeenCalledTimes(1);
  });

  it('routes new free users to the upgrade offer instead of the portal', () => {
    billingQueryState.data = {
      isPro: false,
      plan: null,
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
      stale: false,
      staleReason: null,
    };

    render(<SettingsBillingSection />);

    fireEvent.click(screen.getByRole('button', { name: /get pro/i }));

    expect(pushMock).toHaveBeenCalledWith(
      upgradeOfferHref(APP_ROUTES.SETTINGS_BILLING)
    );
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('surfaces cached billing state warnings inline', () => {
    billingQueryState.data = {
      isPro: true,
      plan: 'pro',
      hasStripeCustomer: true,
      stripeSubscriptionId: 'sub_123',
      stale: true,
      staleReason: 'Payment service temporarily unavailable',
    };

    render(<SettingsBillingSection />);

    expect(screen.getByText('Cached')).toBeInTheDocument();
    expect(
      screen.getByText('Payment service temporarily unavailable')
    ).toBeVisible();
  });

  it('shows Syncing while billing loads', () => {
    billingQueryState.isLoading = true;
    render(<SettingsBillingSection />);
    expect(screen.getByText('Syncing')).toBeVisible();
  });
});
