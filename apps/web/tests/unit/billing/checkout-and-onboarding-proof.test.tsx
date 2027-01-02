import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECKOUT_PROOF_TERMS } from '@/lib/billing/offer/paywall';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  billing: vi.fn(),
  searchParams: vi.fn(() => new URLSearchParams()),
}));

vi.stubGlobal('fetch', mocks.fetch);

vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding/checkout',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => mocks.searchParams(),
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
vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children?: React.ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));
vi.mock('@/lib/analytics', () => ({
  page: vi.fn(),
  track: vi.fn(),
}));
vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: mocks.billing,
}));
vi.mock('@/components/organisms/billing/UpgradeProfilePreview', () => ({
  UpgradeProfilePreview: ({
    preview,
  }: {
    readonly preview: {
      readonly artist: { readonly displayName: string };
      readonly releases: readonly { readonly title: string }[];
    };
  }) => (
    <figure data-testid='upgrade-profile-preview'>
      <p>{preview.artist.displayName}</p>
      {preview.releases.map(release => (
        <p key={release.title}>{release.title}</p>
      ))}
    </figure>
  ),
}));
vi.mock('@/app/onboarding/actions/upgrade-offer', () => ({
  recordOnboardingUpgradeOfferDecision: vi.fn().mockResolvedValue(undefined),
}));

import { CheckoutSuccessClient as CheckoutSuccessPage } from '@/app/billing/success/CheckoutSuccessClient';
import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';

describe('Item 1 & Item 5 — private proof-pending checkout & open-session recovery', () => {
  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.billing.mockReset();
    mocks.searchParams.mockReset();
    mocks.searchParams.mockReturnValue(new URLSearchParams());
  });

  it.each([
    [false, '$12 a month until you cancel.'],
    [true, '$12 a month plus any tax, until you cancel.'],
  ])(
    'names Link and the tax by the button only when Link sells: %s',
    (soldByLink, words) => {
      render(
        <OnboardingCheckoutClient
          plan='pro'
          profileId='profile-seller'
          monthlyPriceId='price_pro_month'
          annualPriceId={null}
          monthlyAmount={1200}
          annualAmount={null}
          spotifyFollowers={null}
          isDefaultUpsell={false}
          soldByLink={soldByLink}
        />
      );
      const terms = screen.getByTestId('onboarding-checkout-terms');
      expect(terms).toHaveTextContent(words);
      expect(
        terms.textContent?.includes(
          'Sold through Link, by Stripe. Your card statement says link.com.'
        )
      ).toBe(soldByLink);
    }
  );

  it('retains <50k unproven artist displayName, catalog preview, and proof-pending terms without claiming live', async () => {
    const { container } = render(
      <OnboardingCheckoutClient
        plan='pro'
        profileId='profile-low-reach'
        monthlyPriceId='price_pro_month'
        annualPriceId={null}
        monthlyAmount={1200}
        annualAmount={null}
        spotifyFollowers={620}
        isDefaultUpsell
        profileLive={false}
        proofPending
        preview={{
          artist: {
            id: 'profile-low-reach',
            username: 'smallindie',
            displayName: 'Small Indie Artist',
            avatarUrl: null,
            bio: null,
            isVerified: false,
          },
          releases: [
            {
              id: 'onboarding-release-rel-1',
              title: 'First Light',
              slug: 'rel-1',
              releaseType: 'album',
              releaseDate: '2025-10-01',
              artworkUrl: null,
              artistNames: ['Small Indie Artist'],
            },
          ],
        }}
      />
    );

    expect(await screen.findByText('Small Indie Artist')).toBeInTheDocument();
    expect(screen.getByText('First Light')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-go-live-terms')).toHaveTextContent(
      CHECKOUT_PROOF_TERMS
    );
    expect(container.textContent?.toLowerCase()).not.toMatch(
      /\b(?:is|are|stays)\s+live\b/
    );
  });

  it('renders open-session recovery with Complete checkout CTA when Stripe session status is open', async () => {
    mocks.searchParams.mockReturnValue(
      new URLSearchParams('session_id=cs_test_open_123')
    );
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        plan: null,
        priceId: null,
        sessionStatus: 'open',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_open_123',
      }),
    });
    mocks.billing.mockReturnValue({
      data: { isPro: false, plan: 'free' },
      isLoading: false,
      isFetched: true,
      error: null,
    });

    render(<CheckoutSuccessPage />);

    expect(
      await screen.findByTestId('checkout-success-recovery')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/nothing was charged\. your checkout is still open/i)
    ).toBeInTheDocument();
    expect(screen.getByTestId('checkout-resume-open-session')).toHaveAttribute(
      'href',
      'https://checkout.stripe.com/c/pay/cs_test_open_123'
    );
    expect(
      screen.queryByTestId('checkout-success-status')
    ).not.toBeInTheDocument();
  });

  it('suppresses shareUrl and live headline on a confirmed onboarding return when proof is pending', async () => {
    mocks.searchParams.mockReturnValue(
      new URLSearchParams('source=onboarding&session_id=cs_test')
    );
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'confirmed',
        paymentStatus: 'paid',
        plan: 'pro',
        priceId: null,
        needsProfile: false,
        proofPending: true,
        profileLive: false,
        profileShareUrl: 'https://jov.ie/should-never-leak',
      }),
    });
    mocks.billing.mockReturnValue({
      data: { isPro: true, plan: 'pro' },
      isLoading: false,
      isFetched: true,
      error: null,
    });

    render(<CheckoutSuccessPage />);

    expect(await screen.findByText(PROOF_PENDING_TERMS)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: "You're on Jovie Pro" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /live/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Open Page' })
    ).not.toBeInTheDocument();
  });

  it('does not declare paid success on direct navigation even when billing is already pro', () => {
    mocks.searchParams.mockReturnValue(
      new URLSearchParams('source=onboarding')
    );
    mocks.billing.mockReturnValue({
      data: { isPro: true, plan: 'pro' },
      isLoading: false,
      isFetched: true,
      error: null,
    });

    render(<CheckoutSuccessPage />);

    expect(screen.getByTestId('checkout-success-recovery')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /you're on/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(PROOF_PENDING_TERMS)).not.toBeInTheDocument();
  });
});
