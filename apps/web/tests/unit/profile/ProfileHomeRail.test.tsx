import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfileHomeRail } from '@/features/profile/ProfileHomeRail';
import type { ProfilePrimaryActionCardRelease } from '@/features/profile/ProfilePrimaryActionCard';
import type { PublicRelease } from '@/features/profile/releases/types';
import type { Artist } from '@/types/db';

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => ({
    location: null,
    isLoading: false,
    error: null,
  }),
}));

function makeArtist(overrides: Partial<Artist> = {}): Artist {
  return {
    id: 'artist-1',
    owner_user_id: 'owner-1',
    handle: 'tim',
    spotify_id: '4u',
    name: 'Tim White',
    image_url: '/images/avatars/tim-white.jpg',
    published: true,
    is_verified: true,
    is_featured: true,
    marketing_opt_out: false,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Artist;
}

function makeRelease(
  overrides: Partial<ProfilePrimaryActionCardRelease> = {}
): ProfilePrimaryActionCardRelease {
  return {
    title: 'The Deep End',
    slug: 'the-deep-end',
    artworkUrl: '/img/releases/the-deep-end.jpg',
    releaseDate: '2026-03-10T07:00:00.000Z',
    revealDate: null,
    releaseType: 'single',
    metadata: null,
    ...overrides,
  };
}

function makePublicRelease(
  overrides: Partial<PublicRelease> = {}
): PublicRelease {
  return {
    id: 'catalog-release',
    title: 'Back Catalog',
    slug: 'back-catalog',
    releaseType: 'single',
    releaseDate: '2025-01-10T07:00:00.000Z',
    revealDate: null,
    artworkUrl: '/img/releases/back-catalog.jpg',
    artistNames: ['Tim White'],
    ...overrides,
  };
}

describe('ProfileHomeRail', () => {
  it('renders the featured shelf, never a PAC card', ({ onTestFinished }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date('2026-03-11T00:00:00Z'));
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={makeRelease({ title: 'Never Say A Word' })}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
      />
    );

    const shelf = screen.getByTestId('profile-featured-shelf');
    expect(screen.queryByTestId('profile-pac')).toBeNull();
    expect(screen.queryByText('Featured')).toBeNull();
    expect(
      within(shelf).getByRole('heading', { name: 'Never Say A Word' })
    ).toBeInTheDocument();
    expect(within(shelf).getByText('Single, March 10')).toBeInTheDocument();
    const artwork = screen.getByTestId('profile-featured-shelf-art');
    expect(artwork).toHaveClass('object-contain');
    expect(artwork).not.toHaveClass('object-cover');
    expect(within(shelf).getByText('Listen')).toBeInTheDocument();
    expect(
      within(shelf).getByRole('link', { name: 'Listen now' })
    ).toHaveAttribute('href');
    expect(screen.getAllByText('Never Say A Word')).toHaveLength(1);
  });

  it('renders no shelf when the profile has no inventory', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={null}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations={false}
        renderMode='preview'
        isSubscribed={false}
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Listen' })).toBeNull();
  });

  it('does not lead Home with merch, a show, or a tip when there is no release', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={null}
        tourDates={[]}
        hasPlayableDestinations={false}
        renderMode='preview'
        hasTip
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf')).toBeNull();
    expect(screen.queryByTestId('profile-pac')).toBeNull();
  });

  it('keeps featured artwork eager and uncropped', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={makeRelease()}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='interactive'
        pacArtPriority={false}
      />
    );

    const artwork = screen.getByTestId('profile-featured-shelf-art');
    expect(artwork).toHaveAttribute('loading', 'eager');
    expect(artwork).toHaveAttribute('fetchpriority', 'high');
    expect(artwork).toHaveAttribute('decoding', 'sync');
    expect(artwork).toHaveClass('object-contain');
  });

  it('keeps release artwork square, not circular', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={makeRelease()}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
      />
    );
    const art = screen.getByTestId('profile-featured-shelf-cover');
    expect(art).not.toHaveClass('rounded-full');
  });

  it('leads with the visible latest release even when the catalog has newer entries', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={makeRelease()}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
        releases={[
          makePublicRelease({
            id: 'release-featured',
            title: 'The Deep End',
            slug: 'the-deep-end',
          }),
          makePublicRelease({
            id: 'release-catalog',
            title: 'Under Lights',
            slug: 'under-lights',
          }),
        ]}
      />
    );

    const shelf = screen.getByTestId('profile-featured-shelf');
    expect(screen.getAllByText('The Deep End')).toHaveLength(1);
    expect(
      within(shelf).getByRole('heading', { name: 'The Deep End' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Under Lights')).not.toBeInTheDocument();
  });

  it('uses a 19px title when the release name is long', () => {
    render(
      <ProfileHomeRail
        artist={makeArtist()}
        latestRelease={makeRelease({
          title: 'Glass Coast (Harbour Lights Remix)',
        })}
        profileSettings={{ showOldReleases: true }}
        hasPlayableDestinations
        renderMode='preview'
      />
    );

    expect(screen.getByTestId('profile-featured-shelf-title')).toHaveAttribute(
      'data-long',
      'true'
    );
  });
});
