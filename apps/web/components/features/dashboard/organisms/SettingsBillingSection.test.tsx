import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { upgradeOfferHref } from '@/lib/billing/upgrade-offer-href';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SettingsBillingSection } from './SettingsBillingSection';

type Billing = {
  isPro: boolean;
  cardFailed?: boolean;
  plan: string | null;
  hasStripeCustomer: boolean;
  stripeSubscriptionId: string | null;
  stale: boolean;
  staleReason: string | null;
  trialEndsAt?: string | null;
};

const { state, mutateMock, pushMock, refetchMock, billingQueryOptions } =
  vi.hoisted(() => ({
    state: {
      data: null as Billing | null,
      isLoading: false,
      isError: false,
      isFetching: false,
      portalError: null as Error | null,
    },
    mutateMock: vi.fn(),
    pushMock: vi.fn(),
    refetchMock: vi.fn(),
    billingQueryOptions: {
      last: null as { enabled?: boolean } | null,
    },
  }));

const sessionState = vi.hoisted(() => ({
  isLoaded: true,
  isSignedIn: true,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/hooks/useJovieAuth', () => ({
  useSessionSafe: () => ({
    isLoaded: sessionState.isLoaded,
    isSignedIn: sessionState.isSignedIn,
  }),
}));

vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: (options: { enabled?: boolean }) => {
    billingQueryOptions.last = options;
    return {
      data: state.data,
      isLoading: state.isLoading,
      isError: state.isError,
      isFetching: state.isFetching,
      refetch: refetchMock,
    };
  },
  usePortalMutation: () => ({
    mutate: mutateMock,
    isPending: false,
    error: state.portalError,
  }),
}));

const pro: Billing = {
  isPro: true,
  plan: 'pro',
  hasStripeCustomer: true,
  stripeSubscriptionId: 'sub_1',
  stale: false,
  staleReason: null,
};

beforeEach(() => {
  sessionState.isLoaded = true;
  sessionState.isSignedIn = true;
  billingQueryOptions.last = null;
  state.data = null;
  state.isLoading = false;
  state.isError = false;
  state.isFetching = false;
  state.portalError = null;
  mutateMock.mockReset();
  pushMock.mockReset();
  refetchMock.mockReset();
});

describe('SettingsBillingSection certificate', () => {
  it('keeps the billing query disabled until the session is loaded', () => {
    sessionState.isLoaded = false;
    sessionState.isSignedIn = false;
    render(<SettingsBillingSection />);
    expect(billingQueryOptions.last).toEqual({ enabled: false });
    expect(document.querySelector('[class*="sm:px-5"]')).toBeNull();
  });

  it('loads, never fails, while the session is still loading', () => {
    sessionState.isLoaded = false;
    sessionState.isSignedIn = false;
    render(<SettingsBillingSection />);
    expect(screen.getByText('Loading billing')).toBeVisible();
    expect(screen.queryByText('Billing unavailable')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry billing' })).toBeNull();
  });

  it('opens the portal for a decline and clears the notice on recovery', async () => {
    state.data = {
      ...pro,
      isPro: false,
      plan: 'free',
      stripeSubscriptionId: null,
      cardFailed: true,
    };
    const { rerender, container } = render(<SettingsBillingSection />);
    expect(
      screen.getByText('Off since your card didn’t go through')
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Update Card' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(mutateMock).toHaveBeenCalledTimes(2);
    await expectNoA11yViolations(container);
    state.data = pro;
    rerender(<SettingsBillingSection />);
    expect(screen.queryByText('Update Card')).toBeNull();
    expect(screen.getByText('Active')).toBeVisible();
  });

  it('keeps the active plan when a paid customer has an old trial date', () => {
    state.data = { ...pro, trialEndsAt: '2025-06-01T00:00:00Z' };
    render(<SettingsBillingSection />);
    expect(screen.getByText('Active')).toBeVisible();
    expect(screen.queryByText(/Your trial ended/)).toBeNull();
  });

  it('opens the Stripe portal for a paying customer', async () => {
    const user = userEvent.setup();
    state.data = pro;
    const { container } = render(<SettingsBillingSection />);

    expect(screen.getByText('Active')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Manage in Stripe/ }));
    expect(mutateMock).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
    expect(pushMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('sends a free artist to the upgrade offer', async () => {
    const user = userEvent.setup();
    state.data = {
      ...pro,
      isPro: false,
      plan: 'free',
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
    };
    const { container } = render(<SettingsBillingSection />);

    expect(screen.getByText('Free plan')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Get Pro/ }));
    expect(pushMock).toHaveBeenCalledWith(
      upgradeOfferHref(APP_ROUTES.SETTINGS_BILLING)
    );
    expect(mutateMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('lets a trial artist buy after opening checkout once', async () => {
    const user = userEvent.setup();
    state.data = {
      ...pro,
      isPro: false,
      plan: 'free',
      stripeSubscriptionId: null,
      trialEndsAt: '2999-01-01T00:00:00Z',
    };
    render(<SettingsBillingSection />);

    expect(
      screen.queryByRole('button', { name: /Manage in Stripe/ })
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: /Get Pro/ }));
    expect(pushMock).toHaveBeenCalledWith(
      upgradeOfferHref(APP_ROUTES.SETTINGS_BILLING)
    );
    await user.click(screen.getByRole('button', { name: /Open/ }));
    expect(mutateMock).toHaveBeenCalledOnce();
  });

  it('retries the status query when billing is unavailable', async () => {
    const user = userEvent.setup();
    state.isError = true;
    refetchMock.mockResolvedValue({});
    const { container } = render(<SettingsBillingSection />);

    expect(
      screen.getByText('We couldn’t load your plan. Try again.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry billing/ }));
    expect(refetchMock).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('ignores clicks while the status is still loading', async () => {
    const user = userEvent.setup();
    state.isLoading = true;
    const { container } = render(<SettingsBillingSection />);

    expect(screen.getByText('Loading billing')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Get Pro/ }));
    expect(refetchMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('shows a long cached warning and the portal error', async () => {
    const reason =
      'Stripe is temporarily unavailable, so this shows the plan we last confirmed. Invoices and payment methods will return when it recovers.';
    state.data = { ...pro, stale: true, staleReason: reason };
    state.portalError = new Error('Could not open the billing portal');
    const { container } = render(<SettingsBillingSection />);

    expect(screen.getByText('Cached')).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(
      screen.getByText('Could not open the billing portal')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders inside an RTL document', async () => {
    state.data = pro;
    const { container } = render(
      <div dir='rtl'>
        <SettingsBillingSection />
      </div>
    );
    expect(
      screen.getByRole('button', { name: /Manage in Stripe/ })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
