import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

vi.mock('@/components/organisms/billing/UpgradeProfilePreview', () => ({
  UpgradeProfilePreview: () => <div data-testid='upgrade-profile-preview' />,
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

describe('CheckoutSuccessPage — plan headline resolution', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pageMock.mockReset();
    trackMock.mockReset();
    useBillingStatusQueryMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it('shows "You\'re on Artist Presence" when the checkout session validates pro', async () => {
    setSearchParams('session_id=cs_test&plan_id=pro');
    mockValidatedSessionPlan('pro');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', {
        name: /you're on artist presence/i,
      })
    ).toBeInTheDocument();
  });

  it('links the confirmed buyer to the conversation supplied by the receipt', async () => {
    const threadId = 'e2346d43-612a-4adc-8771-8bff98aa33c4';
    setSearchParams('session_id=cs_test&return_to=https://evil.test');
    mockValidatedSessionPlan('pro', true, { returnChatThreadId: threadId });
    mockBilling(null);
    render(<CheckoutSuccessPage />);

    const link = await screen.findByRole('link', {
      name: 'Return To Your Conversation',
    });
    expect(link).toHaveAttribute('href', `/app/chat/${threadId}`);
  });

  it('shows "You\'re on Max" when the checkout session validates max', async () => {
    setSearchParams('session_id=cs_test&plan_id=max');
    mockValidatedSessionPlan('max');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', { name: /you're on max/i })
    ).toBeInTheDocument();
  });

  it('does not declare paid success from billing data when the checkout session is missing', () => {
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      screen.getByRole('heading', { name: /checkout not confirmed/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /you're on artist presence/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('checkout-success-status')
    ).not.toBeInTheDocument();
    expect(trackMock).not.toHaveBeenCalledWith(
      'subscription_success',
      expect.any(Object)
    );
    expect(pageMock).not.toHaveBeenCalled();
  });

  it('ignores an unvalidated plan_id when billing data is missing', async () => {
    setSearchParams('plan_id=max');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /checkout not confirmed/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('heading', { name: /you're on max/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /welcome to your new plan/i })
    ).not.toBeInTheDocument();
  });

  it('shows recovery instead of generic paid success when plan_id is invalid AND billing is missing', () => {
    setSearchParams('plan_id=not-a-real-plan');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      screen.getByRole('heading', { name: /checkout not confirmed/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /welcome to your new plan/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /welcome to free/i })
    ).not.toBeInTheDocument();
  });

  it('never shows "Welcome to Free" even when billing reports free', () => {
    mockBilling('free', { isPro: false });
    render(<CheckoutSuccessPage />);
    expect(
      screen.queryByRole('heading', { name: /welcome to free/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /welcome to your new plan/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /checkout not confirmed/i })
    ).toBeInTheDocument();
  });

  it('uses the validated checkout session plan when billing data disagrees', async () => {
    setSearchParams('session_id=cs_test&plan_id=max');
    mockValidatedSessionPlan('max');
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', { name: /you're on max/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /you're on artist presence/i })
    ).not.toBeInTheDocument();
  });

  it('ignores a mismatched raw plan_id and trusts the validated plan', async () => {
    setSearchParams('session_id=cs_test&plan_id=max');
    mockValidatedSessionPlan('pro');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', {
        name: /you're on artist presence/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /you're on max/i })
    ).not.toBeInTheDocument();
  });

  it('uses the same plan title when source=onboarding', async () => {
    setSearchParams('source=onboarding&session_id=cs_test&plan_id=pro');
    mockValidatedSessionPlan('pro');
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', {
        name: /you're on artist presence/i,
      })
    ).toBeInTheDocument();
  });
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

describe('CheckoutSuccessPage — what the plan turned on', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pageMock.mockReset();
    trackMock.mockReset();
    useBillingStatusQueryMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it('names only what Artist Presence turns on today', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByText('Countdown pages and full numbers are on.')
    ).toBeInTheDocument();
    // Delivery is switched off, so a buyer is not told it is on.
    expect(screen.queryByText(/release emails/i)).not.toBeInTheDocument();
    // Internal-only monitoring is never promised to a paying customer.
    expect(screen.queryByText('Monitor')).not.toBeInTheDocument();
    expect(screen.queryByText(/agentic fixes/i)).not.toBeInTheDocument();
  });

  it('says the plan is active for a plan other than Artist Presence', async () => {
    showConfirmedPlan('max');
    mockBilling('max');
    render(<CheckoutSuccessPage />);
    expect(await screen.findByText('Your plan is active.')).toBeInTheDocument();
  });

  it('does not show paid copy when plan cannot be resolved', () => {
    setSearchParams('plan_id=not-a-real-plan');
    mockBilling(null);
    render(<CheckoutSuccessPage />);
    expect(screen.queryByText('Your plan is active.')).not.toBeInTheDocument();
    expect(screen.getByTestId('checkout-success-recovery')).toBeInTheDocument();
  });

  it('never claims a receipt was sent', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    await screen.findByTestId('checkout-success-paid');
    expect(screen.queryByText(/receipt/i)).not.toBeInTheDocument();
  });
});

describe('CheckoutSuccessPage — next step and verification', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pageMock.mockReset();
    trackMock.mockReset();
    useBillingStatusQueryMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it('opens the countdown page when a release is coming, with the page second', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    render(
      <CheckoutSuccessPage
        preview={PREVIEW}
        nextStep={{
          kind: 'countdown',
          label: 'Open Countdown Page',
          href: '/artist/next-single',
          pageHref: '/artist',
        }}
      />
    );
    expect(
      await screen.findByRole('link', { name: 'Open Countdown Page' })
    ).toHaveAttribute('href', '/artist/next-single');
    expect(screen.getByRole('link', { name: 'Open Page' })).toHaveAttribute(
      'href',
      '/artist'
    );
  });

  it('opens the page when no release is coming', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    render(
      <CheckoutSuccessPage
        preview={PREVIEW}
        nextStep={{
          kind: 'page',
          label: 'Open Page',
          href: '/artist',
          pageHref: '/artist',
        }}
      />
    );
    expect(
      await screen.findByRole('link', { name: 'Open Page' })
    ).toHaveAttribute('href', '/artist');
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
  });

  it('opens the app, not the page, while the page waits for proof', async () => {
    setSearchParams('session_id=cs_test&plan_id=pro');
    mockValidatedSessionPlan('pro', true, { proofPending: true });
    mockBilling('pro');
    render(
      <CheckoutSuccessPage
        preview={PREVIEW}
        nextStep={{
          kind: 'page',
          label: 'Open Page',
          href: '/artist',
          pageHref: '/artist',
        }}
      />
    );
    expect(
      await screen.findByRole('link', { name: 'Open Jovie' })
    ).toHaveAttribute('href', '/app');
    expect(
      screen.queryByRole('link', { name: 'Open Page' })
    ).not.toBeInTheDocument();
  });

  it('sends a buyer who paid before claiming a link on to claim it', async () => {
    setSearchParams('session_id=cs_test&plan_id=pro');
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        status: 'confirmed',
        paymentStatus: 'paid',
        plan: 'pro',
        needsProfile: true,
      }),
    });
    mockBilling('pro');
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('link', { name: /claim your link/i })
    ).toHaveAttribute('href', '/start');
    expect(
      screen.queryByRole('link', { name: 'Open Page' })
    ).not.toBeInTheDocument();
  });

  it('shows verification button when isPro is true', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro', { isPro: true });
    render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('button', { name: /request verified badge/i })
    ).toBeInTheDocument();
  });

  it('hides verification button when isPro is false', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro', { isPro: false });
    render(<CheckoutSuccessPage />);
    await screen.findByTestId('checkout-success-paid');
    expect(
      screen.queryByRole('button', { name: /request verified badge/i })
    ).not.toBeInTheDocument();
  });
});

describe('CheckoutSuccessClient — accessible in every state', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    useBillingStatusQueryMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
  });

  it('is accessible while confirming', async () => {
    setSearchParams('session_id=cs_test');
    fetchMock.mockReturnValue(new Promise(() => undefined));
    mockBilling(null);
    const { container } = render(<CheckoutSuccessPage />);
    expect(screen.getByTestId('checkout-success-pending')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('is accessible when a payment did not go through', async () => {
    setSearchParams('session_id=cs_test');
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        status: 'unconfirmed',
        plan: null,
        sessionStatus: 'open',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test',
      }),
    });
    mockBilling(null);
    const { container } = render(<CheckoutSuccessPage />);
    expect(
      await screen.findByRole('heading', { name: "Payment didn't go through" })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('is accessible once paid', async () => {
    showConfirmedPlan('pro');
    mockBilling('pro');
    const { container } = render(<CheckoutSuccessPage />);
    await screen.findByTestId('checkout-success-paid');
    await expectNoA11yViolations(container);
  });

  it('keeps one recovery region when a hidden streamed copy is still in the document', async () => {
    // Next streams the resolved success page into a hidden segment, then
    // reveals it. If that hidden copy is still present when the live page
    // paints, the buyer and a screen reader meet the recovery block twice.
    searchParamsMock.mockReturnValue(new URLSearchParams());
    mockBilling(null);
    const streamed = document.createElement('div');
    streamed.hidden = true;
    streamed.id = 'S:1';
    streamed.innerHTML =
      '<main><div data-testid="checkout-success-recovery">Checkout not confirmed</div></main>';
    document.body.appendChild(streamed);

    try {
      render(<CheckoutSuccessPage />);

      await waitFor(() => {
        expect(
          document.querySelectorAll('[data-testid="checkout-success-recovery"]')
        ).toHaveLength(1);
      });
      expect(
        document
          .querySelector('[data-testid="checkout-success-recovery"]')
          ?.closest('[hidden]')
      ).toBeNull();
    } finally {
      streamed.remove();
    }
  });
});
