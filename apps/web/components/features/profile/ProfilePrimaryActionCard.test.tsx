import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProfilePrimaryActionCard } from './ProfilePrimaryActionCard';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

// The card labels upcoming dates, so the file pins the clock: a relative
// release date and a tour date stay the same every run.
beforeAll(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-01-15T00:00:00.000Z'));
});

afterAll(() => {
  vi.useRealTimers();
});

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => ({
    location: null,
    isLoading: false,
    error: null,
  }),
}));

vi.mock('@/components/features/release/ReleaseCountdown', () => ({
  ReleaseCountdown: ({
    releaseDate,
    releaseTimeZone,
  }: {
    readonly releaseDate: Date;
    readonly releaseTimeZone?: string;
  }) => <time data-zone={releaseTimeZone}>{releaseDate.toISOString()}</time>,
}));

describe('ProfilePrimaryActionCard', () => {
  it('targets UTC midnight for a date-only countdown', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations={false}
        latestRelease={{
          title: 'Future Glow',
          slug: 'future-glow',
          artworkUrl: '/images/releases/neon-hearts.jpg',
          releaseDate: '2026-01-17',
          revealDate: '2026-01-01',
          releaseType: 'single',
        }}
      />
    );
    expect(screen.getByText('2026-01-17T00:00:00.000Z')).toBeInTheDocument();
    expect(screen.getByText('2026-01-17T00:00:00.000Z')).toHaveAttribute(
      'data-zone',
      'America/New_York'
    );
  });

  it('renders the listen fallback card for an artist with playable destinations', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations
      />
    );

    const card = screen.getByTestId('profile-primary-action-card');
    expect(card).toHaveAttribute('data-state', 'listen_fallback');
    expect(card).toHaveTextContent('Tim White');
    expect(screen.getByText('Listen')).toBeInTheDocument();
    // People are circular (JOV-17937): the artist photo is a circle.
    expect(card.querySelector('[data-shape="circle"]')).toHaveClass(
      'rounded-full'
    );
  });

  it('renders the collaborator line through the canonical credit formatter', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        latestRelease={{
          title: 'Neon Hearts',
          slug: 'neon-hearts',
          artworkUrl: '/images/releases/neon-hearts.jpg',
          releaseDate: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          releaseType: 'single',
          metadata: { artistNames: ['Tim White', 'Cosmic Gate', 'LYNX'] },
        }}
        tourDates={[]}
        hasPlayableDestinations={false}
      />
    );

    // ds-cert:credit-format: the profile card never joins credit names
    // locally — collaborators render as "w/ A and B".
    expect(screen.getByText('w/ Cosmic Gate and LYNX')).toBeInTheDocument();
  });

  it('renders nothing when no action state is eligible', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        tourDates={[]}
        hasPlayableDestinations={false}
      />
    );

    expect(
      screen.queryByTestId('profile-primary-action-card')
    ).not.toBeInTheDocument();
  });
});

describe('ProfilePrimaryActionCard tour card', () => {
  it('links the next tour date from the card shell', () => {
    render(
      <ProfilePrimaryActionCard
        artist={PROFILE_STORY_ARTIST}
        tourDates={[
          {
            id: 'show-1',
            profileId: PROFILE_STORY_ARTIST.id,
            externalId: null,
            provider: 'manual',
            eventType: 'tour',
            confirmationStatus: 'confirmed',
            reviewedAt: null,
            title: null,
            venueName: 'The Echo',
            city: 'Los Angeles',
            region: 'CA',
            country: 'US',
            startDate: '2026-02-20',
            startTime: null,
            timezone: null,
            latitude: null,
            longitude: null,
            ticketUrl: 'https://tickets.example.com/show-1',
            ticketStatus: 'available',
            lastSyncedAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ]}
        hasPlayableDestinations
      />
    );

    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      'https://tickets.example.com/show-1'
    );
  });
});
