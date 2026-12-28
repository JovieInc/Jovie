import { describe, expect, it } from 'vitest';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist, LegacySocialLink } from '@/types/db';
import {
  getPublicProfileHistoryExitDelta,
  PUBLIC_EVENTS_NO_SURFACE,
  PUBLIC_EVENTS_NO_UPCOMING,
  PUBLIC_MUSIC_EMPTY_HEADING,
  PUBLIC_MUSIC_ERROR_HEADING,
  readPublicProfileHistoryDepth,
  resolveProfileSurfaceState,
  resolvePublicMusicSurface,
  resolvePublicProfileBackAction,
  shouldOfferPublicEventsDestination,
  shouldShowPublicProfileBackChevron,
  withPublicProfileHistoryDepth,
} from './profile-surface-state';

const artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  handle: 'artist',
  spotify_id: 'spotify-1',
  name: 'Test Artist',
  image_url: 'https://example.com/artist.jpg',
  tagline: 'Independent songwriter.',
  settings: { heroRoleLabel: 'Songwriter' },
  published: true,
  is_verified: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-01-01T00:00:00.000Z',
} satisfies Artist;

const spotifyLink = {
  id: 'spotify',
  artist_id: artist.id,
  platform: 'spotify',
  url: 'https://open.spotify.com/artist/test',
  clicks: 0,
  created_at: '2026-01-01T00:00:00.000Z',
} satisfies LegacySocialLink;

const venmoLink = {
  id: 'venmo',
  artist_id: artist.id,
  platform: 'venmo',
  url: 'https://venmo.com/test',
  clicks: 0,
  created_at: '2026-01-01T00:00:00.000Z',
} satisfies LegacySocialLink;

const upcomingShow = {
  id: 'show-1',
  profileId: artist.id,
  externalId: null,
  provider: 'manual',
  eventType: 'tour',
  confirmationStatus: 'confirmed',
  reviewedAt: '2026-01-01T00:00:00.000Z',
  title: null,
  venueName: 'The Echo',
  city: 'Los Angeles',
  region: 'CA',
  country: 'US',
  startDate: '2026-05-20',
  startTime: null,
  timezone: null,
  latitude: null,
  longitude: null,
  ticketUrl: 'https://tickets.example.com/show-1',
  ticketStatus: 'available',
  lastSyncedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies TourDateViewModel;

describe('resolvePublicMusicSurface', () => {
  it('uses imported catalog before artist streaming', () => {
    expect(
      resolvePublicMusicSurface({
        releases: [
          {
            id: 'release-1',
            title: 'Listed',
            slug: 'listed',
            releaseType: 'single',
            releaseDate: '2026-04-01',
            artworkUrl: null,
            artistNames: ['Test Artist'],
          },
        ],
        hasPlayableDestinations: true,
      }).kind
    ).toBe('catalog');
  });

  it('falls back to artist streaming when slugs are missing', () => {
    expect(
      resolvePublicMusicSurface({
        releases: [
          {
            id: 'release-1',
            title: 'Unlisted',
            slug: '',
            releaseType: 'single',
            releaseDate: '2026-04-01',
            artworkUrl: null,
            artistNames: ['Test Artist'],
          },
        ],
        hasPlayableDestinations: true,
      })
    ).toEqual({ kind: 'artist-streaming' });
  });

  it('uses a genuine empty only when catalog and streaming are both absent', () => {
    expect(
      resolvePublicMusicSurface({
        releases: [],
        hasPlayableDestinations: false,
      })
    ).toEqual({ kind: 'empty' });
  });

  it('does not treat a load failure as an empty catalog', () => {
    expect(
      resolvePublicMusicSurface({
        releases: [],
        hasPlayableDestinations: true,
        catalogLoadFailed: true,
      })
    ).toEqual({ kind: 'error' });
  });
});

describe('shouldOfferPublicEventsDestination', () => {
  it('offers Events only when upcoming dates exist', () => {
    expect(shouldOfferPublicEventsDestination(0)).toBe(false);
    expect(shouldOfferPublicEventsDestination(1)).toBe(true);
    expect(PUBLIC_EVENTS_NO_SURFACE).toBe('No live shows listed.');
    expect(PUBLIC_EVENTS_NO_UPCOMING).toBe('No upcoming shows.');
  });
});

describe('resolveProfileSurfaceState', () => {
  it('prioritizes ticketed shows over music and alerts', () => {
    const state = resolveProfileSurfaceState({
      artist,
      socialLinks: [spotifyLink],
      latestRelease: {
        title: 'New Song',
        slug: 'new-song',
        artworkUrl: 'https://example.com/new-song.jpg',
        releaseDate: '2026-04-01',
        releaseType: 'single',
      },
      tourDates: [upcomingShow],
      hasPlayableDestinations: true,
      activeSubtitle: 'Artist profile',
      now: new Date('2026-04-01T00:00:00.000Z'),
    });

    expect(state.primaryAction).toMatchObject({
      kind: 'tour',
      label: 'Tickets',
      mode: 'tour',
      href: upcomingShow.ticketUrl,
    });
    expect(state.statusPill).toMatchObject({
      kind: 'tour',
      label: 'Upcoming Events',
    });
  });

  it('uses listen when music is playable and no show is upcoming', () => {
    const state = resolveProfileSurfaceState({
      artist,
      socialLinks: [spotifyLink],
      latestRelease: {
        title: 'New Song',
        slug: 'new-song',
        artworkUrl: 'https://example.com/new-song.jpg',
        releaseDate: '2026-04-01',
        releaseTimeZone: 'UTC',
        releaseType: 'single',
      },
      tourDates: [],
      hasPlayableDestinations: true,
      activeSubtitle: 'Artist profile',
      now: new Date('2026-04-01T00:00:00.000Z'),
    });

    expect(state.primaryAction).toMatchObject({
      kind: 'listen',
      label: 'Listen',
      mode: 'listen',
    });
    expect(state.statusPill).toMatchObject({
      kind: 'release',
      label: 'New Release',
    });
  });

  it.each([
    ['2026-04-01T03:59:59Z', 'alerts'],
    ['2026-04-01T04:00:00Z', 'release'],
  ])(
    'switches the default profile pill at New York midnight: %s',
    (now, kind) => {
      const state = resolveProfileSurfaceState({
        artist,
        socialLinks: [spotifyLink],
        latestRelease: {
          title: 'New Song',
          slug: 'new-song',
          artworkUrl: 'https://example.com/new-song.jpg',
          releaseDate: '2026-04-01',
          releaseType: 'single',
        },
        tourDates: [],
        hasPlayableDestinations: true,
        activeSubtitle: 'Artist profile',
        now: new Date(now),
      });
      expect(state.statusPill.kind).toBe(kind);
    }
  );

  // TRU-06 (prod audit 2026-11-28): a 2024 single carried "New Release".
  it('labels a release "New Release" only inside the fresh-release period', () => {
    const pillFor = (releaseDate: string) =>
      resolveProfileSurfaceState({
        artist,
        socialLinks: [spotifyLink],
        latestRelease: {
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: 'https://example.com/never-say-a-word.jpg',
          releaseDate,
          releaseType: 'single',
        },
        profileSettings: { showOldReleases: true },
        tourDates: [],
        hasPlayableDestinations: true,
        activeSubtitle: 'Artist profile',
        now: new Date('2026-11-28T00:00:00.000Z'),
      }).statusPill;

    expect(pillFor('2024-05-10')).toEqual({
      kind: 'release',
      label: 'Latest Release',
    });
    expect(pillFor('2026-10-29').label).toBe('New Release');
    expect(pillFor('2026-10-28').label).toBe('Latest Release');
  });

  it('falls back to alerts for sparse profiles and hides unavailable utilities', () => {
    const state = resolveProfileSurfaceState({
      artist: { ...artist, image_url: undefined, tagline: undefined },
      socialLinks: [],
      latestRelease: null,
      tourDates: [],
      releases: [],
      hasPlayableDestinations: false,
      showPayButton: true,
      activeSubtitle: 'Artist profile',
      now: new Date('2026-04-01T00:00:00.000Z'),
    });

    expect(state.heroImageUrl).toBeNull();
    expect(state.heroSubtitle).toBe('Artist profile');
    expect(state.primaryAction).toMatchObject({
      kind: 'subscribe',
      label: 'Get Alerts',
      mode: 'subscribe',
    });
    expect(state.visibleSocialLinks).toHaveLength(0);
    expect(state.hasTip).toBe(false);
    expect(state.hasReleases).toBe(false);
    expect(state.emptyState.release).toBe(`${PUBLIC_MUSIC_EMPTY_HEADING}.`);
    expect(state.emptyState.tour).toBe('No upcoming shows.');
  });

  it('keeps catalog load failure copy distinct from a genuine empty catalog', () => {
    const state = resolveProfileSurfaceState({
      artist,
      socialLinks: [spotifyLink],
      latestRelease: null,
      tourDates: [],
      releases: [],
      hasPlayableDestinations: true,
      catalogLoadFailed: true,
      activeSubtitle: 'Artist profile',
    });

    expect(state.emptyState.release).toBe(`${PUBLIC_MUSIC_ERROR_HEADING}.`);
    expect(state.hasReleases).toBe(false);
  });

  it('exposes Venmo support only when the pay surface is enabled', () => {
    expect(
      resolveProfileSurfaceState({
        artist,
        socialLinks: [venmoLink],
        showPayButton: true,
        hasPlayableDestinations: false,
        activeSubtitle: 'Artist profile',
      }).hasTip
    ).toBe(true);

    expect(
      resolveProfileSurfaceState({
        artist,
        socialLinks: [venmoLink],
        showPayButton: false,
        hasPlayableDestinations: false,
        activeSubtitle: 'Artist profile',
      }).hasTip
    ).toBe(false);
  });

  // Regression: JOV-4103 — header social icons must surface when profile has
  // Instagram/Twitter/etc. links (not only when the sparse empty case applies).
  it('surfaces high-priority social platforms in the hero social row', () => {
    const instagramLink = {
      id: 'instagram',
      artist_id: artist.id,
      platform: 'instagram',
      url: 'https://instagram.com/test',
      clicks: 0,
      created_at: '2026-01-01T00:00:00.000Z',
    } satisfies LegacySocialLink;
    const twitterLink = {
      id: 'twitter',
      artist_id: artist.id,
      platform: 'twitter',
      url: 'https://x.com/test',
      clicks: 0,
      created_at: '2026-01-01T00:00:00.000Z',
    } satisfies LegacySocialLink;
    const bandcampLink = {
      id: 'bandcamp',
      artist_id: artist.id,
      platform: 'bandcamp',
      url: 'https://test.bandcamp.com',
      clicks: 0,
      created_at: '2026-01-01T00:00:00.000Z',
    } satisfies LegacySocialLink;

    const state = resolveProfileSurfaceState({
      artist,
      socialLinks: [bandcampLink, twitterLink, instagramLink, spotifyLink],
      hasPlayableDestinations: true,
      activeSubtitle: 'Artist profile',
    });

    expect(state.visibleSocialLinks.map(link => link.platform)).toEqual([
      'instagram',
      'twitter',
    ]);
  });

  it('hides the public-profile root back chevron without a history destination', () => {
    expect(
      shouldShowPublicProfileBackChevron({
        isProfileRoot: true,
        hasHistoryDestination: false,
      })
    ).toBe(false);
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 1,
        referrer: '',
      })
    ).toBe('none');
  });

  it('keeps nested-mode back pointed at the profile root', () => {
    expect(
      shouldShowPublicProfileBackChevron({
        isProfileRoot: false,
        hasHistoryDestination: false,
      })
    ).toBe(true);
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: false,
        historyLength: 1,
        referrer: '',
      })
    ).toBe('profile-root');
  });

  it('shows the root back chevron for a signed-in session without history', () => {
    expect(
      shouldShowPublicProfileBackChevron({
        isProfileRoot: true,
        hasHistoryDestination: false,
        isSignedIn: true,
      })
    ).toBe(true);
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 1,
        referrer: '',
        isSignedIn: true,
      })
    ).toBe('app-fallback');
  });

  it('uses history back for a signed-in session when history exists without a referrer', () => {
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 2,
        referrer: '',
        isSignedIn: true,
      })
    ).toBe('history-back');
  });

  it('does not walk internal mode history for a signed-in new-tab arrival', () => {
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 3,
        referrer: '',
        isSignedIn: true,
        arrivalHistoryLength: 1,
      })
    ).toBe('app-fallback');
  });

  it('exits past internal mode entries to the prior app surface', () => {
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 4,
        referrer: '',
        isSignedIn: true,
        arrivalHistoryLength: 2,
        internalHistoryDepth: 2,
      })
    ).toBe('history-exit');
  });

  it('does not overshoot when browser back left a stale history.length', () => {
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 4,
        referrer: '',
        isSignedIn: true,
        arrivalHistoryLength: 2,
        internalHistoryDepth: 0,
      })
    ).toBe('history-back');
  });

  it('reads and stamps profile history depth on history state', () => {
    expect(readPublicProfileHistoryDepth(null)).toBe(0);
    expect(readPublicProfileHistoryDepth({ joviePublicProfileDepth: 2 })).toBe(
      2
    );
    expect(getPublicProfileHistoryExitDelta(2)).toBe(-3);
    expect(getPublicProfileHistoryExitDelta(0)).toBe(-1);
    expect(withPublicProfileHistoryDepth({ keep: true }, 1)).toMatchObject({
      keep: true,
      joviePublicProfileDepth: 1,
    });
  });

  it('exits past internal mode entries for a logged-out referrer arrival', () => {
    expect(
      resolvePublicProfileBackAction({
        isProfileRoot: true,
        historyLength: 4,
        referrer: 'https://jov.ie/explore',
        arrivalHistoryLength: 2,
        internalHistoryDepth: 2,
      })
    ).toBe('history-exit');
  });
});
