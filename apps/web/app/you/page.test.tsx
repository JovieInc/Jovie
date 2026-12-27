import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import UClaimPage, { metadata as alias } from '../u/page';
import YouClaimPage, { metadata } from './page';

describe.each([
  ['/you', YouClaimPage, metadata],
  ['/u', UClaimPage, alias],
] as const)('%s claim page', (_, Page, meta) => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([0, 1])(
    'carries the artist from search %i into free sign-up',
    async index => {
      const id = '0123456789012345678901';
      const name = 'Ivo Lindqvist';
      const fullQuery = '/api/spotify/search?q=Ivo%20Lindqvist&limit=6';
      // A pause while typing can trigger a search for a partial name.
      const search = vi.fn(async (url: RequestInfo | URL) =>
        Response.json(
          url === fullQuery ? [{ id, name, url: '', popularity: 0 }] : []
        )
      );
      vi.stubGlobal('fetch', search);
      render(await Page());
      await userEvent
        .setup()
        .type(screen.getAllByRole('searchbox')[index], name);
      const option = await screen.findByTestId('claim-artist-option');
      expect(search.mock.calls.at(-1)?.[0]).toBe(fullQuery);
      const destination = new URL(
        option.getAttribute('href') ?? '',
        'https://jov.ie'
      );
      expect(destination.pathname).toBe('/start');
      expect(
        resolveStartEntryHandoff(Object.fromEntries(destination.searchParams))
      ).toMatchObject({
        kind: 'spotify_artist',
        artistName: name,
        spotifyUrl: `https://open.spotify.com/artist/${id}`,
      });
    }
  );
  it('serves the full story on a live door and canonicalizes to /you', async () => {
    expect(meta.alternates?.canonical).toBe('/you');
    render(await Page());
    expect(
      screen
        .getAllByRole('heading')
        .map(h => h.textContent?.replaceAll('\n', ' '))
    ).toEqual([
      'Claim your profile.',
      'Every release gets its own link.',
      'Keep the people who visit.',
      'It’s free, and it stays free.',
    ]);
    expect(screen.getByText('Free. No card.')).toBeVisible();
    expect(
      screen.getByText(
        `Pro is ${getPublicPriceClaim('pro').priceLabel} a month if you want more. Your first two weeks include it, with no card.`
      )
    ).toBeVisible();
    expect(screen.getAllByRole('searchbox')).toHaveLength(2);
    expect(screen.getAllByTestId('claim-create-profile')).toHaveLength(2);
    expect(screen.getByTestId('claim-you-login')).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(document.querySelectorAll('header a')).toHaveLength(2);
    expect(screen.getByAltText(/Get Updates/)).toBeInTheDocument();
    expect(
      screen.getByAltText(/Night Ferry on the release page/)
    ).toBeInTheDocument();
  });
});
