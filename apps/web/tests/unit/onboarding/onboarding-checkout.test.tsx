import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  StrictMode,
} from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkoutStartLabel } from '@/app/onboarding/checkout/checkout-copy';
import { cadencePhrase } from '@/lib/billing/offer/claims';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { ARTIST_VISIBILITY_OFFER, toCents } from '@/lib/config/plan-prices';
import { PRICING } from '@/lib/config/pricing';
import {
  getEntitlements,
  getPlanDisplayName,
  PRICING_COMPARISON,
} from '@/lib/entitlements/registry';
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

vi.mock('@jovie/ui', () => ({
  Button: ({
    children,
    asChild,
    variant: _variant,
    size: _size,
    ...props
  }: {
    readonly children: React.ReactNode;
    readonly asChild?: boolean;
    readonly variant?: string;
    readonly size?: string;
    readonly [key: string]: unknown;
  }) =>
    asChild && isValidElement(children) ? (
      cloneElement(children as ReactElement<Record<string, unknown>>, props)
    ) : (
      <button type='button' {...props}>
        {children}
      </button>
    ),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
    readonly [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding/checkout',
  useSearchParams: () =>
    new URLSearchParams('returnTo=%2Fapp%2Fdashboard%2Fearnings'),
}));

vi.mock('@/components/organisms/billing/UpgradeProfilePreview', () => ({
  UpgradeProfilePreview: ({
    preview,
  }: {
    readonly preview: { readonly artist: { readonly displayName: string } };
  }) => (
    <figure data-testid='upgrade-profile-preview'>
      {preview.artist.displayName}
    </figure>
  ),
}));

vi.mock('@/lib/analytics', () => ({ track: trackMock }));

vi.mock('@/lib/auth/plan-intent', () => ({
  clearPlanIntent: clearPlanIntentMock,
}));

vi.mock('@/app/onboarding/actions/upgrade-offer', () => ({
  recordOnboardingUpgradeOfferDecision: recordOfferDecisionMock,
}));

import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';

const appRoot = resolve(__dirname, '../../..');
const checkoutClientSourcePath =
  'app/onboarding/checkout/OnboardingCheckoutClient.tsx';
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
    Object.defineProperty(navigator, 'sendBeacon', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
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

  it('leads with the price, the plan, three paid differences and one button', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);

    expect(
      screen.getByRole('heading', { level: 1, name: '$12 a month' })
    ).toBeInTheDocument();
    expect(screen.getByText('$12')).toBeInTheDocument();
    expect(screen.getByText('a month')).toBeInTheDocument();
    const lines = screen.getByTestId('onboarding-checkout-offer-lines');
    const pro = getEntitlements('pro').limits;
    const free = getEntitlements('free').limits;
    const badge = PRICING_COMPARISON.flatMap(group => group.features).find(
      row => row.name === 'Verified badge'
    );
    expect(badge).toMatchObject({ free: false, pro: true });
    expect(pro.analyticsRetentionDays).toBeGreaterThan(
      free.analyticsRetentionDays!
    );
    expect(pro.aiWeeklyMessageLimit).toBeGreaterThan(
      free.aiWeeklyMessageLimit!
    );
    expect(
      Array.from(lines.querySelectorAll('li'), node => node.textContent)
    ).toEqual([
      `90 days of numbers, not 30`,
      `${pro.aiWeeklyMessageLimit} messages to Jovie a week, not ${free.aiWeeklyMessageLimit}`,
      "A verified badge, once we confirm it's you",
    ]);
    expect(
      screen.getByRole('button', { name: 'Start for $12' })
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
        level: 1,
        name: `${formatAmountNoCents(defaultProps.monthlyAmount)} ${cadencePhrase('month')}`,
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId('onboarding-checkout-plan')).toHaveTextContent(
      getPlanDisplayName('pro')
    );
    const price = screen.getByTestId('onboarding-checkout-price');
    expect(price).toHaveTextContent(
      formatAmountNoCents(defaultProps.monthlyAmount)
    );
    expect(screen.getByTestId('onboarding-checkout-cadence')).toHaveTextContent(
      cadencePhrase('month')
    );
    const start = screen.getByTestId('onboarding-checkout-start');
    expect(start).toBeEnabled();
    expect(start).toHaveAccessibleName(
      checkoutStartLabel(price.textContent ?? '')
    );
  });

  it('binds the headline and Start to the same monthly Stripe price and records each action once', async () => {
    const offer = ARTIST_VISIBILITY_OFFER.pro;
    const cents = toCents(offer.monthlyUsd);
    expect(PRICING.pro.monthly.amount).toBe(cents);
    const price = formatAmountNoCents(cents);
    for (const file of [
      checkoutClientSourcePath,
      'app/onboarding/checkout/checkout-copy.ts',
    ]) {
      const source = readFileSync(resolve(appRoot, file), 'utf8');
      expect(source).not.toMatch(/Jovie Pro|\$\d|\b(?:180|90|70|30|15)\b/);
    }
    render(
      <StrictMode>
        <OnboardingCheckoutClient
          {...defaultProps}
          monthlyAmount={PRICING.pro.monthly.amount}
        />
      </StrictMode>
    );
    expect(screen.getByRole('heading')).toHaveTextContent(`${price} a month`);
    expect(screen.getByTestId('onboarding-checkout-plan')).toHaveTextContent(
      offer.displayName
    );
    await userEvent.click(
      screen.getByRole('button', { name: checkoutStartLabel(price) })
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toMatchObject({
      priceId: defaultProps.monthlyPriceId,
      source: 'onboarding',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Not Now' }));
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
    const cta = screen.getByRole('button', { name: 'Start for $12' });
    const terms = screen.getByTestId('onboarding-checkout-terms');
    expect(terms).toHaveTextContent(
      'Renews monthly. Cancel anytime, no partial refunds.'
    );
    expect(
      cta.compareDocumentPosition(terms) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByText('Jovie profiles are free forever.')
    ).toBeInTheDocument();
  });

  it("draws the artist's own page below the offer", () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    const preview = screen.getByTestId('upgrade-profile-preview');
    expect(preview).toHaveTextContent('Ivo Lindqvist');
    expect(
      screen
        .getByRole('button', { name: 'Start for $12' })
        .compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('draws no page at all rather than a stand-in when there is none', () => {
    render(<OnboardingCheckoutClient {...defaultProps} preview={null} />);
    expect(
      screen.queryByTestId('upgrade-profile-preview')
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^@/)).not.toBeInTheDocument();
  });

  it('keeps the checkout button on neutral primary styling, with no boxes or accent', () => {
    const source = readFileSync(
      resolve(appRoot, checkoutClientSourcePath),
      'utf8'
    );
    const checkoutCtaSource = source.match(
      /<Button\s+[\s\S]*?onClick=\{handleCheckout\}[\s\S]*?<\/Button>/
    )?.[0];
    expect(checkoutCtaSource).toBeDefined();
    expect(checkoutCtaSource).toContain("variant='primary'");
    expect(checkoutCtaSource).not.toMatch(/bg-accent|variant='accent'/);
    expect(source).not.toMatch(
      /ContentSurfaceCard|AppShellFrame|linear-accent/
    );
  });

  it('switches to the yearly price and terms', async () => {
    const user = userEvent.setup();
    render(<OnboardingCheckoutClient {...withAnnual} />);

    await user.click(screen.getByRole('radio', { name: /yearly/i }));

    expect(screen.getByText('$96')).toBeInTheDocument();
    expect(screen.getByText('a year')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start for $96' })).toBeEnabled();
    expect(screen.getByTestId('onboarding-checkout-terms')).toHaveTextContent(
      'Renews yearly.'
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
    await user.click(screen.getByRole('button', { name: 'Start for $96' }));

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
    await user.click(screen.getByRole('button', { name: 'Start for $12' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your card was declined.');
    const cta = screen.getByRole('button', { name: 'Start for $12' });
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
    await user.click(screen.getByRole('button', { name: 'Start for $12' }));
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
    expect(skip).toHaveTextContent('Not Now');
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

  it('records the offer as accepted server-side when checkout starts', async () => {
    const user = userEvent.setup();
    render(
      <OnboardingCheckoutClient {...defaultProps} profileId={PROFILE_ID} />
    );
    await user.click(screen.getByRole('button', { name: 'Start for $12' }));
    expect(recordOfferDecisionMock).toHaveBeenCalledWith(
      PROFILE_ID,
      'accepted',
      'pro'
    );
  });

  it('records the offer as dismissed server-side when skipped', async () => {
    const user = userEvent.setup();
    render(
      <OnboardingCheckoutClient {...defaultProps} profileId={PROFILE_ID} />
    );
    await user.click(screen.getByTestId('onboarding-checkout-skip'));
    expect(recordOfferDecisionMock).toHaveBeenCalledWith(
      PROFILE_ID,
      'dismissed',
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
      PROOF_PENDING_TERMS
    );
  });

  it('says the artist is already on the plan instead of selling it', () => {
    render(<OnboardingCheckoutClient {...defaultProps} alreadyOnPlan />);
    expect(
      screen.getByRole('heading', { name: "You're on Jovie Pro" })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      RETURN_TO
    );
    expect(
      screen.queryByRole('button', { name: /start for/i })
    ).not.toBeInTheDocument();
    expect(trackMock).not.toHaveBeenCalledWith(
      'onboarding_checkout_shown',
      expect.anything()
    );
  });

  it('sells certified capabilities, never internal-only monitoring or fan emails', () => {
    render(<OnboardingCheckoutClient {...defaultProps} />);
    expect(screen.queryByText(/monitoring/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\bfans?\b/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/start free/i)).not.toBeInTheDocument();
  });
});
