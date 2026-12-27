import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaidReceipt } from '@/components/organisms/billing/UpgradeConfirmation';
import { resolveUpgradeNextStep } from '@/lib/billing/upgrade-preview';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const {
  fetchMock,
  pageMock,
  trackMock,
  useBillingStatusQueryMock,
  searchParamsMock,
} = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  pageMock: vi.fn(),
  trackMock: vi.fn(),
  useBillingStatusQueryMock: vi.fn(),
  searchParamsMock: vi.fn(() => new URLSearchParams()),
}));

vi.stubGlobal('fetch', fetchMock);

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParamsMock(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
  }) => <a href={href}>{children}</a>,
}));

vi.mock('@/components/atoms/Confetti', () => ({
  ConfettiOverlay: (props: { readonly viewport?: boolean }) => (
    <div
      data-testid='confetti-overlay'
      data-viewport={props.viewport ? 'true' : 'false'}
    />
  ),
}));

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children?: string }) => (
    <button type='button'>{children}</button>
  ),
}));

vi.mock('@/lib/analytics', () => ({
  page: pageMock,
  track: trackMock,
}));

vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: useBillingStatusQueryMock,
}));

import { CheckoutSuccessClient as CheckoutSuccessPage } from './CheckoutSuccessClient';

function setSearchParams(query: string) {
  searchParamsMock.mockReturnValue(new URLSearchParams(query));
}

function mockBilling(
  plan: string | null,
  opts: { readonly isPro?: boolean; readonly isLoading?: boolean } = {}
) {
  const derivedIsPro = plan === 'pro' || plan === 'max' || plan === 'trial';
  const isLoading = opts.isLoading ?? false;
  useBillingStatusQueryMock.mockReturnValue({
    data: isLoading
      ? undefined
      : {
          isPro: opts.isPro ?? derivedIsPro,
          plan,
        },
    isLoading,
    isFetched: !isLoading,
    error: null,
  });
}

function mockValidatedSessionPlan(
  plan: string | null,
  ok = true,
  extras: Record<string, unknown> = {}
) {
  fetchMock.mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: vi.fn().mockResolvedValue({
      status: plan ? 'confirmed' : 'unconfirmed',
      plan,
      paymentStatus: plan ? 'paid' : null,
      ...extras,
    }),
  });
}

function showConfirmedPlan(plan: string, query?: string) {
  setSearchParams(query ?? `session_id=cs_test&plan_id=${plan}`);
  mockValidatedSessionPlan(plan);
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolver => {
    resolve = resolver;
  });

  return { promise, resolve };
}

describe('CheckoutSuccessPage — analytics and shell', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pageMock.mockReset();
    trackMock.mockReset();
    useBillingStatusQueryMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it('emits subscription_success + checkout_success only after the session is confirmed', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    await screen.findByTestId('checkout-success-paid');
    await waitFor(() => {
      expect(trackMock).toHaveBeenCalledWith(
        'subscription_success',
        expect.any(Object)
      );
      expect(pageMock).toHaveBeenCalledWith(
        'checkout_success',
        expect.objectContaining({ conversion: true })
      );
    });
  });

  it('does not emit conversion analytics for a session plan that is not confirmed', async () => {
    setSearchParams('session_id=cs_test&plan_id=pro');
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        status: 'pending',
        plan: 'pro',
        paymentStatus: 'paid',
      }),
    });
    mockBilling(null);
    const view = render(<CheckoutSuccessPage />);
    expect(
      await screen.findByTestId('checkout-success-pending')
    ).toBeInTheDocument();
    expect(trackMock).not.toHaveBeenCalledWith(
      'subscription_success',
      expect.any(Object)
    );
    expect(pageMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('confetti-overlay')).not.toBeInTheDocument();
    view.unmount();
  });

  it('emits checkout_celebration_shown with the validated canonical planType', async () => {
    setSearchParams('session_id=cs_test&plan_id=growth'); // legacy alias -> max
    mockValidatedSessionPlan('max');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    await waitFor(() => {
      expect(trackMock).toHaveBeenCalledWith('checkout_celebration_shown', {
        planType: 'max',
      });
    });
  });

  it('emits checkout_celebration_shown once when billing and session plans differ', async () => {
    const deferredPlan = createDeferred<{
      ok: true;
      json: () => Promise<{ plan: string }>;
    }>();

    setSearchParams('session_id=cs_test&plan_id=max');
    fetchMock.mockReturnValue(deferredPlan.promise);
    mockBilling('pro');
    render(<CheckoutSuccessPage />);

    expect(trackMock).not.toHaveBeenCalledWith('checkout_celebration_shown', {
      planType: 'pro',
    });
    expect(trackMock).not.toHaveBeenCalledWith(
      'subscription_success',
      expect.any(Object)
    );
    expect(screen.getByTestId('checkout-success-pending')).toBeInTheDocument();

    deferredPlan.resolve({
      ok: true,
      json: async () => ({
        status: 'confirmed',
        plan: 'max',
        paymentStatus: 'paid',
      }),
    });

    await waitFor(() => {
      expect(trackMock).toHaveBeenCalledWith('checkout_celebration_shown', {
        planType: 'max',
      });
    });
    expect(
      trackMock.mock.calls.filter(
        ([event]) => event === 'checkout_celebration_shown'
      )
    ).toHaveLength(1);
  });

  const PREVIEW = {
    artist: {
      id: 'profile-1',
      username: 'artist',
      displayName: 'Artist',
      avatarUrl: null,
      bio: null,
      isVerified: false,
    },
    releases: [],
  } as const;

  it.each([true, false])(
    'public account with upcoming release %s',
    async upcoming => {
      setSearchParams('session_id=cs_test');
      mockValidatedSessionPlan('pro', true, {
        profileLive: true,
        proofPending: false,
      });
      mockBilling('pro');
      const preview = {
        ...PREVIEW,
        releases: upcoming
          ? [
              {
                id: 'next',
                title: 'Horizon',
                releaseType: 'single' as const,
                slug: 'next',
                releaseDate: '2999-01-01',
                artworkUrl: null,
                artistNames: ['Artist'],
              },
            ]
          : [],
      };
      const { container } = render(
        <CheckoutSuccessPage
          preview={preview}
          nextStep={resolveUpgradeNextStep(preview, Date.now())}
        />
      );
      expect(
        await screen.findByRole('link', {
          name: 'Open Jovie',
        })
      ).toHaveAttribute('href', '/app');
      expect(screen.getByText('Get your badge next.')).toBeVisible();
      expect(screen.queryByText(/countdown|add release/i)).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Request Badge' })
      ).toBeEnabled();
      expect(screen.queryByText(/Confirm it/)).toBeNull();
      expect(screen.queryByTestId('checkout-success-status')).toBeNull();
      await waitFor(() => {
        expect(trackMock).toHaveBeenCalledWith(
          'subscription_success',
          expect.objectContaining({
            version: 'noEmails',
          })
        );
      });
      await expectNoA11yViolations(container);
    }
  );

  it.each([false, true])(
    'uses exportable rows and honors an existing badge %s',
    async verified => {
      setSearchParams('session_id=cs_test');
      mockValidatedSessionPlan('pro', true, {
        profileLive: true,
        proofPending: false,
      });
      mockBilling('pro');
      render(
        <CheckoutSuccessPage
          hasEmails
          preview={{
            ...PREVIEW,
            artist: { ...PREVIEW.artist, isVerified: verified },
          }}
        />
      );
      await screen.findByTestId('checkout-success-paid');
      if (verified) {
        expect(screen.getByRole('link', { name: 'Open Jovie' })).toBeVisible();
        expect(screen.queryByText(/badge|download/i)).toBeNull();
      } else {
        expect(
          screen.getByText('Download your list, or get your badge next.')
        ).toBeVisible();
        expect(
          screen.getByRole('link', { name: 'Download Your List' })
        ).toHaveAttribute('href', '/app/contacts?tab=audience&list=all');
      }
    }
  );

  it('shows the shared form only after confirmed payment for a pending claim', async () => {
    setSearchParams('session_id=cs_test');
    mockValidatedSessionPlan('pro', true, {
      profileLive: false,
      proofPending: true,
      total: 1725,
      currency: 'usd',
      renewsAt: 4070908800,
    });
    mockBilling('pro');
    render(
      <CheckoutSuccessPage
        claimStage='proof_needed'
        claimScreen={
          <>
            <span>Shared proof form</span>
            <PaidReceipt />
          </>
        }
      />
    );
    expect(screen.queryByText('Shared proof form')).toBeNull();
    expect(await screen.findByText('Shared proof form')).toBeVisible();
    expect(screen.getByTestId('checkout-success-status')).toHaveTextContent(
      'Paid $17.25.'
    );
    expect(screen.queryByText('Request Badge')).toBeNull();
    await waitFor(() => {
      expect(pageMock).toHaveBeenCalledWith(
        'checkout_success',
        expect.objectContaining({ version: 'proof_needed' })
      );
    });
  });

  it('settles in place on verified paid success: no confetti, a status pill and the billing link', async () => {
    showConfirmedPlan('pro');
    mockValidatedSessionPlan('pro', true, {
      total: 1725,
      currency: 'usd',
      renewsAt: 4070908800,
    });
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(screen.queryByTestId('confetti-overlay')).not.toBeInTheDocument();
    expect(
      await screen.findByTestId('checkout-success-status')
    ).toHaveTextContent('Paid $17.25. Renews');
    expect(screen.getByRole('link', { name: 'Billing' })).toHaveAttribute(
      'href',
      '/billing'
    );
    expect(
      screen
        .getByTestId('checkout-success-paid')
        .querySelector('.translate-y-6')
    ).toBeNull();
  });

  it('does not declare paid success when checkout-session fetch fails', async () => {
    setSearchParams('session_id=cs_test&plan_id=pro');
    mockValidatedSessionPlan(null, false);
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByTestId('checkout-success-recovery')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /welcome to your new plan/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('confetti-overlay')).not.toBeInTheDocument();
    expect(trackMock).not.toHaveBeenCalledWith(
      'subscription_success',
      expect.any(Object)
    );
    expect(
      screen.getByRole('button', { name: /check again/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open jovie/i })).toHaveAttribute(
      'href',
      '/app'
    );
    expect(
      screen.queryByRole('button', { name: /retry checkout/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/your plan has not changed/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/payment received/i)).not.toBeInTheDocument();
  });

  it('keeps direct navigation in recovery with no conversion events while billing is still loading', () => {
    mockBilling(null, { isLoading: true });
    render(<CheckoutSuccessPage />);
    expect(screen.getByTestId('checkout-success-recovery')).toBeInTheDocument();
    expect(
      screen.queryByTestId('checkout-success-pending')
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('confetti-overlay')).not.toBeInTheDocument();
    expect(pageMock).not.toHaveBeenCalled();
    expect(trackMock).not.toHaveBeenCalledWith(
      'subscription_success',
      expect.any(Object)
    );
  });

  it('maps legacy founding -> Pro when it matches the validated session plan', async () => {
    setSearchParams('session_id=cs_test&plan_id=founding');
    mockValidatedSessionPlan('pro');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', {
        name: /you're on jovie pro/i,
      })
    ).toBeInTheDocument();
  });

  it('maps legacy growth -> Max when it matches the validated session plan', async () => {
    setSearchParams('session_id=cs_test&plan_id=growth');
    mockValidatedSessionPlan('max');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', { name: /you're on max/i })
    ).toBeInTheDocument();
  });
});
