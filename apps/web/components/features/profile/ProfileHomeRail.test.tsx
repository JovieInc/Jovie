import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { inquiryArtist } from './booking-press-fixture';
import { ProfileHomeRail } from './ProfileHomeRail';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => ({
    location: null,
    isLoading: false,
    error: null,
  }),
}));

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; src?: string | null }) => (
    <img alt='' src={props.src ?? undefined} />
  ),
}));

const RELEASE_BASE = {
  releaseType: 'single',
  artworkUrl: null,
  artistNames: ['Tim White'],
  previewUrl: null,
} as const;

describe('ProfileHomeRail', () => {
  it('places inquiries before trailing songs even without a featured song', () => {
    render(
      <ProfileHomeRail
        artist={inquiryArtist}
        hasPlayableDestinations={false}
        renderTrailing={() => <div>More songs</div>}
      />
    );
    expect(
      screen
        .getByRole('button', { name: 'Booking & Press' })
        .compareDocumentPosition(screen.getByText('More songs'))
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('renders the featured shelf as the only Home lead', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: '/images/avatars/tim-white.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        profileSettings={{ showOldReleases: true }}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
      />
    );

    const shelf = screen.getByTestId('profile-featured-shelf');
    expect(shelf).toHaveTextContent('Never Say A Word');
    expect(screen.queryByTestId('profile-pac')).toBeNull();
    expect(screen.queryByText('Featured')).toBeNull();
    expect(screen.queryByTestId('profile-home-carousel')).toBeNull();
  });

  it('puts the next tab under the shelf in place of More Releases (JOV-17936)', () => {
    const renderTrailing = vi.fn((slug: string | null) => (
      <p data-testid='trailing-tab'>{slug}</p>
    ));
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        releases={[
          {
            ...RELEASE_BASE,
            id: 'new',
            title: 'Raw Energy',
            slug: 'raw-energy',
            releaseDate: '2024-06-01T00:00:00.000Z',
          },
          {
            ...RELEASE_BASE,
            id: 'old',
            title: 'Older Song',
            slug: 'older-song',
            releaseDate: '2022-01-01T00:00:00.000Z',
          },
        ]}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='interactive'
        isSubscribed={false}
        renderTrailing={renderTrailing}
      />
    );

    expect(screen.getByTestId('trailing-tab')).toHaveTextContent('raw-energy');
    expect(screen.queryByTestId('profile-home-more-releases')).toBeNull();
  });

  it('renders nothing when the profile has no release', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations={false}
        renderMode='preview'
        isSubscribed={false}
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf')).toBeNull();
    expect(screen.queryByTestId('profile-pac')).toBeNull();
  });

  it('does not fake a release shelf from streaming destinations alone', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Listen' })).toBeNull();
  });

  it('features the newest playable release, not a far-future one', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        releases={[
          {
            ...RELEASE_BASE,
            id: 'future',
            title: 'Future Glow',
            slug: 'future-glow',
            releaseDate: '2036-11-30T00:00:00.000Z',
          },
          {
            ...RELEASE_BASE,
            id: 'out',
            title: 'Raw Energy',
            slug: 'raw-energy',
            releaseDate: '2024-06-01T00:00:00.000Z',
          },
        ]}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='interactive'
        isSubscribed={false}
      />
    );

    const shelf = screen.getByTestId('profile-featured-shelf');
    expect(shelf).toHaveTextContent('Raw Energy');
    expect(shelf).not.toHaveTextContent('Future Glow');
    expect(screen.getByRole('link', { name: 'Listen' })).toHaveAttribute(
      'href',
      expect.stringContaining('/raw-energy')
    );
  });

  it('never labels an unreleased-only subject as listenable', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        releases={[
          {
            ...RELEASE_BASE,
            id: 'future',
            title: 'Future Glow',
            slug: 'future-glow',
            releaseDate: '2036-11-30T00:00:00.000Z',
          },
        ]}
        tourDates={[]}
        hasPlayableDestinations
        renderMode='preview'
        isSubscribed={false}
      />
    );

    expect(screen.getByText('Listen')).toBeTruthy();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });

  it('drops the cover square when the release has no picture', () => {
    render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: null,
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        profileSettings={{ showOldReleases: true }}
        hasPlayableDestinations
        renderMode='preview'
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf-cover')).toBeNull();
    expect(screen.getByTestId('profile-featured-shelf')).toHaveAttribute(
      'data-artwork',
      'none'
    );
  });

  it('has no axe violations with a featured shelf or with no release', async () => {
    const { container, rerender } = render(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: '/images/avatars/tim-white.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        profileSettings={{ showOldReleases: true }}
        hasPlayableDestinations
        renderMode='preview'
      />
    );
    await expectNoA11yViolations(container);

    rerender(
      <ProfileHomeRail
        artist={PROFILE_STORY_ARTIST}
        hasPlayableDestinations={false}
        renderMode='preview'
      />
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      /Profile Highlights From/
    );
    await expectNoA11yViolations(container);
  });

  describe('songs under the featured shelf (JOV-17949)', () => {
    const catalog = [
      '2024-06-01',
      '2023-05-01',
      '2022-04-01',
      '2021-03-01',
      '2020-02-01',
    ].map((date, index) => ({
      ...RELEASE_BASE,
      id: `release-${index}`,
      title: `Release ${index}`,
      slug: `release-${index}`,
      releaseDate: `${date}T00:00:00.000Z`,
    }));

    it('lists the remaining releases newest first, without the featured one', () => {
      render(
        <ProfileHomeRail
          artist={PROFILE_STORY_ARTIST}
          releases={catalog}
          tourDates={[]}
          hasPlayableDestinations
          isSubscribed={false}
        />
      );

      expect(screen.getByTestId('profile-featured-shelf')).toHaveTextContent(
        'Release 0'
      );
      const more = screen.getByTestId('profile-home-more-releases');
      const rows = within(more).getAllByRole('link');
      expect(rows.map(row => row.getAttribute('href'))).toEqual([
        '/timwhite/release-1',
        '/timwhite/release-2',
        '/timwhite/release-3',
        '/timwhite/release-4',
      ]);
    });

    it('shows no list for a profile with one release', () => {
      render(
        <ProfileHomeRail
          artist={PROFILE_STORY_ARTIST}
          releases={catalog.slice(0, 1)}
          tourDates={[]}
          hasPlayableDestinations
          isSubscribed={false}
        />
      );

      expect(screen.getByTestId('profile-featured-shelf')).toHaveTextContent(
        'Release 0'
      );
      expect(screen.queryByTestId('profile-home-more-releases')).toBeNull();
    });

    it('shows neither shelf nor list for a profile with no releases', () => {
      render(
        <ProfileHomeRail
          artist={PROFILE_STORY_ARTIST}
          releases={[]}
          tourDates={[]}
          hasPlayableDestinations
          isSubscribed={false}
        />
      );

      expect(screen.queryByTestId('profile-featured-shelf')).toBeNull();
      expect(screen.queryByTestId('profile-home-more-releases')).toBeNull();
    });

    it('keeps embedded previews to the shelf alone', () => {
      render(
        <ProfileHomeRail
          artist={PROFILE_STORY_ARTIST}
          releases={catalog}
          tourDates={[]}
          hasPlayableDestinations
          renderMode='preview'
          isSubscribed={false}
        />
      );

      expect(screen.queryByTestId('profile-home-more-releases')).toBeNull();
    });
  });
});
