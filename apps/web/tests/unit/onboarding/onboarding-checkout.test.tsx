import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cadencePhrase } from '@/lib/billing/offer/claims';
import { CHECKOUT_PROOF_TERMS, paywall } from '@/lib/billing/offer/paywall';
import { ARTIST_VISIBILITY_OFFER, toCents } from '@/lib/config/plan-prices';
import { PRICING } from '@/lib/config/pricing';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import { formatAmountNoCents } from '@/lib/utils/format-number';

const {
  clearPlanIntentMock,
  fetchMock,
  hrefState,
  recordOfferDecisionMock,
  trackMock,
} = vi.hoisted(() => ({
  clearPlanIntentMock: vi.fn(),
  fetchMock: vi.fn(),
  hrefState: { current: 'http://localhost/onboarding/checkout' },
  recordOfferDecisionMock: vi.fn().mockResolvedValue({ ok: true }),
  trackMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding/checkout',
  useSearchParams: () =>
    new URLSearchParams('returnTo=%2Fapp%2Fdashboard%2Fearnings'),
}));

vi.mock('@/lib/analytics', () => ({ track: trackMock }));

vi.mock('@/lib/auth/plan-intent', () => ({
  clearPlanIntent: clearPlanIntentMock,
}));

vi.mock('@/app/onboarding/actions/upgrade-offer', () => ({
  recordOnboardingUpgradeOfferDecision: recordOfferDecisionMock,
}));

import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';

const RETURN_TO = '/start?resume=profile-ready';
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';

const PREVIEW = {
  artist: {
    id: PROFILE_ID,
    username: 'ivolindqvist',
    displayName: 'Ivo Lindqvist',
    avatarUrl: null,
    bio: null,
    isVerified: false,
  },
  releases: [],
};

const defaultProps = {
  canRequestBadge: true,
  plan: 'pro' as const,
  profileId: null as string | null,
  monthlyPriceId: 'price_monthly',
  annualPriceId: null as string | null,
  monthlyAmount: 1200,
  annualAmount: null as number | null,
  spotifyFollowers: 5000,
  isDefaultUpsell: false,
  preview: PREVIEW,
};

const withAnnual = {
  ...defaultProps,
  annualPriceId: 'price_annual',
  annualAmount: 9600,
};

describe('OnboardingCheckoutClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    hrefState.current = 'http://localhost/onboarding/checkout';
    window.sessionStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: {
        get href() {
          return hrefState.current;
        },
        set href(value: string) {
          hrefState.current = value;
        },
      },
    });
  });

  it.each([
    ['2031-01-01T23:59:00Z', 'today'],
    ['2031-01-02T00:00:00Z', 'tomorrow'],
    ['2031-01-18T00:00:00Z', 'in 17 days'],
  ])('shows the UTC calendar day for %s', (releaseDate, expected) => {
    const { container } = render(
      <OnboardingCheckoutClient
        {...defaultProps}
        initialNow={Date.parse('2031-01-01T22:00:00Z')}
        preview={{
          ...PREVIEW,
          releases: [
            {
              id: '1',
              title: 'Night',
              slug: 'night',
              releaseType: 'single',
              releaseDate,
              artworkUrl: null,
              artistNames: [],
            },
          ],
        }}
      />
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Get a verified badge.'
    );
    expect(container).toHaveTextContent('Out ' + expected);
    expect(trackMock).toHaveBeenCalledWith(
      'onboarding_checkout_shown',
      expect.objectContaining({ version: 'badge' })
    );
  });

  it('shows and submits the locked price', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Declined' }),
    });
    render(
      <OnboardingCheckoutClient
        {...defaultProps}
        monthlyPriceId='price_earlier'
        monthlyAmount={1250}
      />
    );
    expect(screen.getByTestId('onboarding-checkout-price')).toHaveTextContent(
      '$12.50'
    );
    expect(screen.getByTestId('onboarding-checkout-terms')).toHaveTextContent(
      '$12.50'
    );
    fireEvent.click(screen.getByRole('button', { name: paywall.button }));
    await screen.findByRole('alert');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).priceId).toBe(
      'price_earlier'
    );
  });

  it('offers a retry without a price or purchase on lock failure', () => {
    render(
      <OnboardingCheckoutClient
        {...defaultProps}
        monthlyPriceId=''
        monthlyAmount={0}
      />
    );
    expect(screen.queryByTestId('onboarding-checkout-price')).toBeNull();
    expect(screen.queryByTestId('onboarding-checkout-start')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('leads with the plan, the price, what only Pro adds and one button', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Jovie Pro' })
    ).toBeInTheDocument();
    expect(screen.getByText('$12')).toBeInTheDocument();
    expect(screen.getByText('a month')).toBeInTheDocument();
    const lines = screen.getByTestId('onboarding-checkout-offer-lines');
    expect(lines.querySelectorAll('li')).toHaveLength(3);
    expect(lines).not.toHaveTextContent(/emails?/i);
    expect(lines).toHaveTextContent('Which music app people tap');
    expect(lines).toHaveTextContent('A verified badge');
    expect(
      screen.getByRole('button', { name: paywall.button })
    ).toBeInTheDocument();
    expect(trackMock).toHaveBeenCalledWith(
      'onboarding_checkout_shown',
      expect.objectContaining({
        plan: 'pro',
        has_spotify: true,
        has_annual: false,
        intent_source: 'paid_intent',
      })
    );
  });

  it('renders what the production checkout certification checks', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    // Same values as tests/e2e/utils/prod-cert-checkout-entry.ts, so a copy
    // change fails here before it reaches a production promotion.
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: getPlanDisplayName('pro'),
      })
    ).toBeInTheDocument();
    const price = screen.getByTestId('onboarding-checkout-price');
    expect(price).toHaveTextContent(
      formatAmountNoCents(defaultProps.monthlyAmount)
    );
    expect(screen.getByTestId('onboarding-checkout-cadence')).toHaveTextContent(
      cadencePhrase('month')
    );
    const start = screen.getByTestId('onboarding-checkout-start');
    expect(start).toBeEnabled();
    expect(start).toHaveAccessibleName(paywall.button);
  });

  it('binds the price and the button to the same monthly Stripe price and records each action once', async () => {
    const offer = ARTIST_VISIBILITY_OFFER.pro;
    const cents = toCents(offer.monthlyUsd);
    expect(PRICING.pro.monthly.amount).toBe(cents);
    const price = formatAmountNoCents(cents);
    render(
      <StrictMode>
        <OnboardingCheckoutClient
          {...defaultProps}
          monthlyAmount={PRICING.pro.monthly.amount}
        />
      </StrictMode>
    );
    expect(screen.getByTestId('onboarding-checkout-price')).toHaveTextContent(
      price
    );
    expect(
      screen.getByRole('heading', { level: 2, name: offer.displayName })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: paywall.button }));
    const starts = fetchMock.mock.calls.filter(
      ([url]) => url === '/api/stripe/checkout'
    );
    expect(starts).toHaveLength(1);
    expect(JSON.parse(starts[0]![1].body)).toMatchObject({
      priceId: defaultProps.monthlyPriceId,
      source: 'onboarding',
    });
    await userEvent.click(screen.getByRole('button', { name: paywall.exit }));
    for (const event of ['shown', 'initiated', 'skipped']) {
      expect(
        trackMock.mock.calls.filter(
          ([name]) => name === `onboarding_checkout_${event}`
        )
      ).toHaveLength(1);
    }
  });

  it('shows the approved billing timing only during an active trial', () => {
    const { rerender } = render(
      <OnboardingCheckoutClient {...defaultProps} trialDaysRemaining={1} />
    );
    expect(screen.getByTestId('onboarding-checkout-trial')).toHaveTextContent(
      'If you upgrade during your trial, billing starts today.'
    );
    rerender(
      <OnboardingCheckoutClient {...defaultProps} trialDaysRemaining={null} />
    );
    expect(screen.queryByTestId('onboarding-checkout-trial')).toBeNull();
  });

  it('keeps the renewal terms and the free-page promise by the button', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    const cta = screen.getByRole('button', { name: paywall.button });
    const terms = screen.getByTestId('onboarding-checkout-terms');
    expect(terms).toHaveTextContent(
      '$12 a month until you cancel. Cancel anytime in Settings > Billing. One full refund per person, if you ask within 30 days after your most recent charge.'
    );
    expect(
      cta.compareDocumentPosition(terms) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByText(
        'If you leave Pro, your page stays free and fans can still sign up on it.'
      )
    ).toBeInTheDocument();
  });

  it("draws the artist's own page before the offer", () => {
    const { rerender } = render(<OnboardingCheckoutClient {...defaultProps} />);
    const preview = screen.getByTestId('upgrade-profile-preview');
    expect(preview).toHaveTextContent('Ivo Lindqvist');
    expect(
      screen
        .getByRole('button', { name: paywall.button })
        .compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_PRECEDING
    ).toBeTruthy();
    // The picture shows the badge exactly when the headline offers it.
    const badge = () => screen.queryByTitle('Verified Jovie Profile');
    expect(badge()).toBeInTheDocument();
    rerender(
      <OnboardingCheckoutClient {...defaultProps} canRequestBadge={false} />
    );
    expect(badge()).toBeNull();
  });

  it('draws no page at all rather than a stand-in when there is none', () => {
    render(<OnboardingCheckoutClient {...defaultProps} preview={null} />);
    expect(
      screen.queryByTestId('upgrade-profile-preview')
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^@/)).not.toBeInTheDocument();
  });

  it('switches to the yearly price and terms', async () => {
    const user = userEvent.setup();
    render(<OnboardingCheckoutClient {...withAnnual} />);
    await user.click(screen.getByRole('radio', { name: /yearly/i }));
    expect(screen.getByText('$96')).toBeInTheDocument();
    expect(screen.getByText('a year')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: paywall.button })).toBeEnabled();
    expect(screen.getByTestId('onboarding-checkout-terms')).toHaveTextContent(
      '$96 a year until you cancel.'
    );
  });

  it('starts yearly checkout from a draft and requests the verified Stripe receipt', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.com/session_123' }),
    });
    render(<OnboardingCheckoutClient {...withAnnual} profileLive={false} />);
    await user.click(screen.getByRole('radio', { name: /yearly/i }));
    await user.click(screen.getByRole('button', { name: paywall.button }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/stripe/checkout',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            priceId: 'price_annual',
            humanConfirmed: true,
            returnTo: RETURN_TO,
            source: 'onboarding',
            showBillingReceipt: true,
            attemptId: JSON.parse(
              fetchMock.mock.calls.find(
                ([path]) => path === '/api/stripe/checkout'
              )?.[1].body
            ).attemptId,
          }),
        })
      );
    });
    expect(trackMock).toHaveBeenCalledWith(
      'onboarding_checkout_initiated',
      expect.objectContaining({
        plan: 'pro',
        price_id: 'price_annual',
        interval: 'year',
        intent_source: 'paid_intent',
      })
    );
    expect(hrefState.current).toBe('https://checkout.stripe.com/session_123');
  });

  it('shows the failure under the button and restores it', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Your card was declined.' }),
    });
    render(<OnboardingCheckoutClient {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: paywall.button }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "Checkout didn't open. You haven't been charged. Try again."
    );
    const cta = screen.getByRole('button', { name: paywall.button });
    expect(cta).toBeEnabled();
    expect(
      cta.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(hrefState.current).toBe('http://localhost/onboarding/checkout');
  });

  it('marks the button busy while checkout opens', async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(new Promise(() => undefined));
    render(<OnboardingCheckoutClient {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: paywall.button }));
    const busy = screen.getByRole('button', { name: 'Opening Checkout…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    expect(screen.getByTestId('onboarding-checkout-start')).toBeEnabled();
    expect(screen.getByTestId('onboarding-checkout-skip')).toBeEnabled();
  });

  it('returns an expired session to the same offer after sign-in', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    render(<OnboardingCheckoutClient {...defaultProps} />);
    await user.click(screen.getByTestId('onboarding-checkout-start'));
    expect(hrefState.current).toBe(
      '/signin?redirect_url=%2Fonboarding%2Fcheckout'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears paid intent and moves on to the normalized free path from Not Now', async () => {
    const user = userEvent.setup();
    render(<OnboardingCheckoutClient {...defaultProps} />);
    const skip = screen.getByTestId('onboarding-checkout-skip');
    expect(skip).toHaveTextContent('Not now');
    expect(skip.className).toContain('focus-ring-themed');
    expect(skip.className).toContain('before:min-h-11');
    await user.click(skip);
    expect(clearPlanIntentMock).toHaveBeenCalled();
    expect(trackMock).toHaveBeenCalledWith(
      'onboarding_checkout_skipped',
      expect.objectContaining({ plan: 'pro', intent_source: 'paid_intent' })
    );
    expect(hrefState.current).toBe(RETURN_TO);
  });

  it('emits proof-to-claim checkout when session attribution is present', () => {
    window.sessionStorage.setItem('jovie_proof_claim', '1');
    render(<OnboardingCheckoutClient {...defaultProps} />);
    expect(trackMock).toHaveBeenCalledWith(
      'checkout',
      expect.objectContaining({
        campaignKey: 'proof-to-claim',
        plan: 'pro',
        source: 'onboarding_checkout',
      })
    );
  });

  it('does not emit proof-to-claim checkout without attribution', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    expect(trackMock).not.toHaveBeenCalledWith('checkout', expect.anything());
  });

  it.each([
    [paywall.button, 'accepted'],
    ['Not now', 'dismissed'],
  ])('records %s server-side', async (name, decision) => {
    render(
      <OnboardingCheckoutClient {...defaultProps} profileId={PROFILE_ID} />
    );
    await userEvent.click(screen.getByRole('button', { name }));
    expect(recordOfferDecisionMock).toHaveBeenCalledWith(
      PROFILE_ID,
      decision,
      'pro'
    );
  });

  it('does not record a decision when no profile is attached', async () => {
    const user = userEvent.setup();
    render(<OnboardingCheckoutClient {...defaultProps} />);
    await user.click(screen.getByTestId('onboarding-checkout-skip'));
    expect(recordOfferDecisionMock).not.toHaveBeenCalled();
  });

  it('keeps the go-live terms for a profile not verified yet', () => {
    render(<OnboardingCheckoutClient {...defaultProps} proofPending />);
    expect(screen.getByTestId('checkout-go-live-terms')).toHaveTextContent(
      CHECKOUT_PROOF_TERMS
    );
  });

  it('says the artist is already on the plan instead of selling it', () => {
    render(<OnboardingCheckoutClient {...defaultProps} alreadyOnPlan />);
    expect(
      screen.getByRole('heading', { name: "You're on Jovie Pro." })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      RETURN_TO
    );
    expect(
      screen.queryByRole('button', { name: paywall.button })
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(trackMock).not.toHaveBeenCalledWith(
      'onboarding_checkout_shown',
      expect.anything()
    );
  });

  it('sells certified capabilities, never internal-only monitoring or fan emails', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    expect(screen.queryByText(/monitoring/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/send.*fans?.*email/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/start free/i)).not.toBeInTheDocument();
  });
});
