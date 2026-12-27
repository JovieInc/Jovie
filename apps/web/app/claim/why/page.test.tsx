import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ClaimWhyPage, { metadata } from './page';

const lookup = vi.hoisted(() => vi.fn());
const gate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/availability/server', () => ({ requireDoor: gate }));
vi.mock('@/app/[username]/_lib/public-profile-loader', () => ({
  getProfileAndLinks: lookup,
}));
vi.mock('@/lib/releases/public-release-loader', () => ({
  getCachedPublicReleasesForProfile: async () => [],
}));
vi.mock('@/components/site/MarketingHeader', () => ({
  MarketingHeader: () => null,
}));
vi.mock('../ClaimArtistSearch', () => ({
  ClaimArtistSearch: () => <input aria-label='Artist search' />,
}));

const profile = {
  id: 'profile',
  username: 'riverlane',
  display_name: 'Artist One',
  is_public: true,
  is_claimed: false,
  spotify_id: 'artist-id',
};

async function show(handle?: string) {
  render(
    await ClaimWhyPage({ searchParams: Promise.resolve({ profile: handle }) })
  );
  expect(screen.queryByText(/Get Alerts/i)).toBeNull();
  expect(screen.getAllByRole('term').at(-1)).toHaveTextContent(
    'Can I have it taken down?'
  );
}

describe('claim explanation', () => {
  afterEach(() => {
    cleanup();
    gate.mockReset();
    lookup.mockReset();
  });
  it('checks availability before looking up the handle', async () => {
    gate.mockRejectedValueOnce(new Error('hidden'));
    await expect(show(profile.username)).rejects.toThrow('hidden');
    expect(gate).toHaveBeenCalledWith('route:/claim/why');
    expect(lookup).not.toHaveBeenCalled();
  });
  it('links the public unclaimed artist to their own claim', async () => {
    lookup.mockResolvedValue({ status: 'ok', profile });
    await show(profile.username);
    expect(screen.getByText(profile.display_name)).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    for (const link of screen.getAllByRole('link', {
      name: /claim (your )?profile/i,
    })) {
      expect(link).toHaveAttribute('href', '/riverlane/claim');
    }
    expect(metadata.alternates?.canonical).toBe('/claim/why');
  });
  it('offers search without a handle', async () => {
    await show();
    expect(
      screen.getByText('Free. No card, and never your Spotify password.')
    ).toBeVisible();
    expect(
      screen.getByText(
        'Nothing. Jovie Pro is $20 a month, and you can say no to it.'
      )
    ).toBeVisible();
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('href', '#find-artist');
  });
  it.each([
    null,
    { ...profile, is_claimed: true },
    { ...profile, is_public: false },
    { ...profile, spotify_id: null },
  ])('uses the same demo and search for unavailable artist %#', async value => {
    lookup.mockResolvedValue({
      status: value ? 'ok' : 'not_found',
      profile: value,
    });
    await show(profile.username);
    expect(lookup).toHaveBeenCalledWith(profile.username, 'direct');
    expect(screen.getByRole('textbox')).toBeVisible();
    expect(screen.getByText('Ivo Lindqvist')).toBeVisible();
    expect(screen.queryByText(profile.display_name)).toBeNull();
  });
});
