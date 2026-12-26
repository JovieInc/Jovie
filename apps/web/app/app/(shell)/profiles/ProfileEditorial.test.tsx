import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Artist } from '@/types/db';
import type { ProfilesWorkspaceData, ProfileWorkspaceSurfaceRow } from './data';
import { ProfileEditorial } from './ProfileEditorial';

const artist: Artist = {
  id: 'fixture',
  owner_user_id: 'fixture-owner',
  name: 'Vale Orchard',
  handle: 'vale-orchard',
  spotify_id: '',
  tagline: 'Songs for the last train home.',
  location: 'Portland',
  hometown: 'Eugene',
  genres: ['Folk', 'Indie pop'],
  is_verified: true,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-12-23',
};
const data: ProfilesWorkspaceData = {
  profileId: artist.id,
  artist: {
    name: artist.name,
    username: artist.handle,
    avatarUrl: '/artist.jpg',
    isPublic: true,
  },
  rows: [],
  monitoringLimit: null,
  monitoredCount: 0,
  qualifiedShare: null,
  bestJovieRank: 2,
  lastObservedAt: '2026-12-23',
  providerAvailable: true,
};
const row: ProfileWorkspaceSurfaceRow = {
  id: 'surface',
  rowType: 'surface',
  kind: 'social',
  platform: 'youtube',
  label: artist.name,
  handle: null,
  url: 'https://example.invalid/channel',
  trackedUrl: null,
  qualificationStatus: 'qualified',
  isOfficial: true,
  monitoringState: 'active',
  rank: null,
  previousRank: null,
  lastObservedAt: null,
  observedDisplayName: artist.name,
  identityPhoto: {
    url: 'https://example.invalid/picture',
    verified: true,
    kind: 'profile',
    source: 'connector',
    observedAt: null,
    freshness: 'unknown',
  },
};

describe('Profile editorial', () => {
  it('uses only verified portraits and observed names, once per service', () => {
    const { container } = render(
      <ProfileEditorial
        data={data}
        rows={[
          row,
          row,
          { ...row, id: 'preview:pending', platform: 'pending' },
          { ...row, kind: 'jovie', platform: 'jovie' },
        ]}
        artist={artist}
      />
    );
    expect(container).toHaveTextContent(
      'On 1 service · same name on 1 · your photo on 1 · checked Dec 23'
    );
    expect(container).toHaveTextContent('Folk, Indie pop');
    expect(screen.getByRole('img', { name: /Verified/ })).toBeVisible();
    expect(container).not.toHaveTextContent(/rank|#2|Public/);
  });
  it.each([
    ['location', 'Lives in'],
    ['hometown', 'From'],
    ['genres', 'Sound'],
    ['tagline', artist.tagline],
    ['is_verified', 'Verified Jovie Profile'],
  ] as const)('omits missing %s', (key, label) => {
    render(
      <ProfileEditorial
        data={data}
        rows={[]}
        artist={{ ...artist, [key]: undefined }}
      />
    );
    expect(screen.queryByText(label ?? '')).toBeNull();
    if (key === 'is_verified')
      expect(screen.queryByRole('img', { name: /Verified/ })).toBeNull();
  });
  it('hides absent facts and does not use a label or unverified image as evidence', () => {
    const { container } = render(
      <ProfileEditorial
        data={{
          ...data,
          lastObservedAt: null,
          artist: { name: '', username: '', avatarUrl: null, isPublic: false },
        }}
        rows={[]}
      />
    );
    expect(container).not.toHaveTextContent(
      /service|checked|same name|your photo|Not set|0|@|jov.ie/
    );
    expect(container.querySelector('img,h1,dl')).toBeNull();
    const result = render(
      <ProfileEditorial
        data={data}
        rows={[
          {
            ...row,
            observedDisplayName: null,
            identityPhoto: { ...row.identityPhoto!, verified: false },
          },
        ]}
      />
    );
    expect(result.container).not.toHaveTextContent(/same name|your photo/);
  });
  it('shares the profile URL and hides a failed avatar and its badge', () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const { container } = render(
      <ProfileEditorial data={data} artist={artist} rows={[]} />
    );
    const previous = navigator.share;
    Object.defineProperty(navigator, 'share', {
      value: share,
      configurable: true,
    });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      expect(share).toHaveBeenCalledWith({
        url: screen
          .getByRole('link', { name: 'Open page' })
          .getAttribute('href'),
      });
    } finally {
      Object.defineProperty(navigator, 'share', {
        value: previous,
        configurable: true,
      });
    }
    const photo = container.querySelector('img');
    if (!photo) throw new Error('Expected avatar');
    fireEvent.error(photo);
    expect(screen.queryByRole('img', { name: /Verified/ })).toBeNull();
  });
});
