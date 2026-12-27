import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';

const fetchMock = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding/checkout',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/app/onboarding/actions/upgrade-offer', () => ({
  recordOnboardingUpgradeOfferDecision: vi.fn(async () => ({ ok: true })),
}));

const props = {
  plan: 'pro' as const,
  profileId: null,
  monthlyPriceId: 'price_monthly',
  annualPriceId: null,
  monthlyAmount: 2000,
  annualAmount: null,
  spotifyFollowers: null,
  isDefaultUpsell: false,
  preview: null,
};

it('ignores failed preparation and offers a real link until pagehide', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  try {
    const url = 'https://checkout.stripe.com/pay';
    fetchMock.mockImplementation(async path => {
      if (path.endsWith('/prepare')) throw new Error('network');
      return Response.json({ url });
    });
    render(<OnboardingCheckoutClient {...props} />);
    await act(() => vi.advanceTimersByTimeAsync(1200));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByTestId('onboarding-checkout-start'));
    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(
      screen.getByRole('link', { name: 'Continue to Stripe' })
    ).toHaveAttribute('href', url);
    fireEvent(window, new PageTransitionEvent('pagehide'));
    expect(screen.queryByText('Continue to Stripe')).toBeNull();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
