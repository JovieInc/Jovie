import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CLAIM_YOU_COPY, CLAIM_YOU_SCREENSHOTS } from './claim-you-copy';
import YouClaimPage, { metadata } from './page';

vi.mock('@/components/marketing/MarketingPhoneImage', () => ({
  MarketingPhoneImage: ({ scenarioId }: { readonly scenarioId: string }) => (
    <img alt={scenarioId} data-scenario={scenarioId} />
  ),
}));

vi.mock('@/lib/availability/server', () => ({
  requireDoor: vi.fn(async () => undefined),
}));

vi.mock('../claim/ClaimArtistSearch', () => ({
  ClaimArtistSearch: () => <div data-testid='claim-artist-search' />,
  ClaimArtistSearchPageProvider: ({
    children,
  }: {
    readonly children: ReactNode;
  }) => children,
}));

describe('/you claim page', () => {
  it('canonicalizes to /you', () => {
    expect(metadata.alternates?.canonical).toBe('/you');
  });

  it('renders the four screens, the real search, and the catalog shots', async () => {
    render(await YouClaimPage());

    expect(screen.getByTestId('claim-you-page')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: CLAIM_YOU_COPY.hero.heading })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: CLAIM_YOU_COPY.signup.heading })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: CLAIM_YOU_COPY.release.heading })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: CLAIM_YOU_COPY.close.heading })
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('claim-artist-search')).toHaveLength(2);
    expect(screen.getByTestId('claim-you-login')).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(
      screen.getByRole('img', { name: CLAIM_YOU_SCREENSHOTS.profile })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: CLAIM_YOU_SCREENSHOTS.signup })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: CLAIM_YOU_SCREENSHOTS.release })
    ).toBeInTheDocument();
  });

  it('keeps the locked words and never says your page', () => {
    const source = [
      'app/you/page.tsx',
      'app/you/ClaimYouPage.tsx',
      'app/you/claim-you-copy.ts',
      'app/you/claim-you.css',
      'app/u/page.tsx',
    ]
      .map(path => readFileSync(resolve(process.cwd(), path), 'utf8'))
      .join('\n');

    expect(source).toContain('Claim your profile.');
    expect(source).toContain('Find your artist on Spotify.');
    expect(source).toContain('Your name’s on it.');
    expect(source).toContain('Every release gets');
    expect(source).toContain('its own link.');
    expect(source).toContain('claim-you-release-crop');
    expect(source).toContain('radial-gradient');
    expect(source).toContain('hero-fade.png');
    expect(source).toContain('hero-fade-phone.png');
    expect(source).toContain('hero-edge-fade.png');
    expect(source).toContain('close-fade.png');
    expect(source).toContain('close-fade-desktop.png');
    expect(source).toContain('var(--color-bg-base)');
    expect(source).toContain('getPublicPriceClaim');
    expect(source).toContain('FREE_CLAIM.displayName');
    expect(source).not.toMatch(/your page/i);
    expect(source).not.toMatch(/\$\d/);
    expect(source).not.toMatch(/email on release day/i);
  });

  it('serves the same page at /u', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/u/page.tsx'),
      'utf8'
    );
    expect(source).toContain("from '../you/ClaimYouPage'");
    expect(source).not.toContain('export const revalidate');
  });
});
