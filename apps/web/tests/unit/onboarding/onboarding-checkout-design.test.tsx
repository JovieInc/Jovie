import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@jovie/ui', () => ({
  Button: ({ children }: { readonly children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/onboarding/checkout',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/molecules/Avatar/Avatar', () => ({
  Avatar: ({ alt }: { readonly alt: string }) => (
    <div role='img' aria-label={alt} />
  ),
}));

vi.mock('@/components/molecules/ContentSurfaceCard', () => ({
  ContentSurfaceCard: ({ children }: { readonly children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/components/organisms/AppShellFrame', () => ({
  AppShellFrame: ({ main }: { readonly main?: ReactNode }) => <div>{main}</div>,
}));

vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { readonly children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

vi.mock('@/app/onboarding/actions/upgrade-offer', () => ({
  recordOnboardingUpgradeOfferDecision: vi.fn(),
}));

vi.mock('@/lib/entitlements/registry', () => ({
  getLimit: () => 180,
  getEntitlements: () => ({ marketing: { displayName: 'Artist Presence' } }),
}));

import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';

const props = {
  plan: 'pro' as const,
  profileId: null,
  monthlyPriceId: 'price_monthly',
  annualPriceId: null,
  monthlyAmount: 3900,
  annualAmount: null,
  displayName: 'Tim White',
  username: 'timwhite',
  avatarUrl: null,
  spotifyFollowers: 5000,
  isDefaultUpsell: true,
};

describe('upgrade page design rules (JOV-17930)', () => {
  it('uses a sentence-case heading', () => {
    render(<OnboardingCheckoutClient {...props} />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Upgrade to Artist Presence',
      })
    ).toBeInTheDocument();
  });

  it('shows Jovie branding as a flat row, not a card inside the preview card', () => {
    render(<OnboardingCheckoutClient {...props} />);
    const row = screen.getByText('Jovie branding').parentElement;
    expect(row?.className).not.toMatch(/\bbg-|\bborder\b|rounded/);
    expect(screen.getByText('Visible').className).not.toMatch(/\bbg-/);
  });

  it('keeps decorative icons off the accent color', () => {
    const { container } = render(<OnboardingCheckoutClient {...props} />);
    expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
    expect(container.querySelector('svg[class*="linear-accent"]')).toBeNull();
  });

  it('says audience, not fan', () => {
    render(<OnboardingCheckoutClient {...props} />);
    expect(screen.getByText(/audience capture are live/i)).toBeInTheDocument();
    expect(screen.queryByText(/\bfans?\b/i)).not.toBeInTheDocument();
  });
});
