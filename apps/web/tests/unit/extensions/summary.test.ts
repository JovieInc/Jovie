import {
  buildSpotifyArtistStartPath,
  spotifyArtistNameFromTitle,
} from '@jovie/extension-contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getExtensionFlags,
  getMatchingDomainFlag,
} from '@/lib/extensions/flags';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';

const mockGetSessionContext = vi.hoisted(() => vi.fn());
const mockGetReleasesForProfile = vi.hoisted(() => vi.fn());
const mockDbSelectLimit = vi.hoisted(() => vi.fn());
const mockDbSelectOrderBy = vi.hoisted(() => vi.fn());
const mockDbSelectWhere = vi.hoisted(() => vi.fn());
const mockDbSelectFrom = vi.hoisted(() => vi.fn());
const mockDbSelect = vi.hoisted(() => vi.fn());

vi.hoisted(() => {
  mockDbSelectLimit.mockResolvedValue([]);
  mockDbSelectOrderBy.mockReturnValue({ limit: mockDbSelectLimit });
  mockDbSelectWhere.mockReturnValue({ orderBy: mockDbSelectOrderBy });
  mockDbSelectFrom.mockReturnValue({ where: mockDbSelectWhere });
  mockDbSelect.mockReturnValue({ from: mockDbSelectFrom });
});

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mockGetSessionContext,
}));
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: async () => ({ userId: 'user_123' }),
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
  },
}));
vi.mock('@/lib/db/schema/links', () => ({
  socialLinks: {
    id: 'id',
    platform: 'platform',
    url: 'url',
    creatorProfileId: 'creatorProfileId',
    state: 'state',
    updatedAt: 'updatedAt',
  },
}));
vi.mock('@/lib/db/schema/tour', () => ({
  tourDates: {
    id: 'id',
    title: 'title',
    startDate: 'startDate',
    venueName: 'venueName',
    city: 'city',
    region: 'region',
    country: 'country',
    ticketUrl: 'ticketUrl',
    profileId: 'profileId',
  },
}));
vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  asc: vi.fn(),
  desc: vi.fn(),
  eq: vi.fn(),
  gte: vi.fn(),
}));

vi.mock('@/lib/discography/queries', () => ({
  getReleasesForProfile: mockGetReleasesForProfile,
}));

import { GET } from '@/app/api/extension/summary/route';
import { buildExtensionSummary } from '@/lib/extensions/summary';

const artistId = '6M2wZ9GZgrQXHCFfjv46we';
const artistUrl = `https://open.spotify.com/artist/${artistId}`;

describe('extension summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionContext.mockResolvedValue({
      profile: {
        id: 'profile_123',
        displayName: 'Night Shift',
        username: 'nightshift',
        usernameNormalized: 'nightshift',
        avatarUrl: null,
      },
    });
    mockGetReleasesForProfile.mockResolvedValue([]);
  });

  it.each([
    { path: `/artist/${artistId}?si=tracking#tab`, hasProfile: false },
    { path: `/intl-en/artist/${artistId}?si=locale#tab`, hasProfile: true },
  ])(
    'reviews a Spotify artist from $path (profile: $hasProfile)',
    async ({ path, hasProfile }) => {
      if (!hasProfile)
        mockGetSessionContext.mockResolvedValueOnce({ profile: null });
      const query = new URLSearchParams({
        url: `https://open.spotify.com${path}`,
        title: '  Night\u0000 Shift | Spotify  ',
      });
      const response = await GET(
        new Request(`https://jov.ie/api/extension/summary?${query}`)
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toMatchObject({
        subject: 'user_123',
        status: 'ready',
        context: { pageKind: 'discovery', url: artistUrl },
        entities: [],
        discoverySuggestions: [
          { artistId, artistUrl, artistName: 'Night Shift', hasProfile },
        ],
      });
      expect(mockGetReleasesForProfile).not.toHaveBeenCalled();
      expect(mockDbSelect).not.toHaveBeenCalled();
    }
  );

  it.each([
    `https://open.spotify.com/track/${artistId}`,
    `https://open.spotify.com/album/${artistId}`,
    `https://open.spotify.com/intl-en/playlist/${artistId}`,
    `https://open.spotify.com/artist/${artistId.slice(1)}`,
    `https://open.spotify.com/artist/_${artistId.slice(1)}`,
    `${artistUrl}/related`,
    `http://open.spotify.com/artist/${artistId}`,
    `https://open.spotify.com:444/artist/${artistId}`,
    `https://sub.open.spotify.com/artist/${artistId}`,
  ])('rejects unsupported Spotify URLs: %s', async url => {
    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL(url),
      pageTitle: 'Artist - Spotify',
    });
    expect(summary).toMatchObject({
      status: 'unsupported',
      discoverySuggestions: [],
    });
    expect(buildSpotifyArtistStartPath(url, 'Artist')).toBeNull();
  });

  it.each([
    ['Night Shift - Spotify', 'Night Shift'],
    ['\u202e  Night\n Shift | Spotify  ', 'Night Shift'],
    ['Spotify', 'Spotify Artist'],
    [null, 'Spotify Artist'],
    [`${'a'.repeat(79)}🎵 | Spotify`, 'a'.repeat(79)],
  ])('normalizes and caps the artist title %s', (title, name) => {
    expect(spotifyArtistNameFromTitle(title)).toBe(name);
  });

  it('hands the reviewed identity to the existing /start parser', () => {
    const artistName = 'Night Shift & Friends';
    const path = buildSpotifyArtistStartPath(artistUrl, artistName);
    expect(path).toMatch(/^\/start\?/);
    const url = new URL(path ?? '', 'https://jov.ie');
    expect(
      resolveStartEntryHandoff(Object.fromEntries(url.searchParams))
    ).toEqual({
      kind: 'spotify_artist',
      prompt: `Help me set up my artist profile using ${artistUrl}`,
      spotifyUrl: artistUrl,
      artistName,
    });
    expect(
      buildSpotifyArtistStartPath(`${artistUrl}?si=tracking`, artistName)
    ).toBeNull();
    expect(
      buildSpotifyArtistStartPath(
        `https://open.spotify.com/intl-en/artist/${artistId}`,
        artistName
      )
    ).toBeNull();
  });

  it('disables domains via EXTENSION_DISABLED_DOMAINS env var', () => {
    const originalDisabledDomains = process.env.EXTENSION_DISABLED_DOMAINS;
    process.env.EXTENSION_DISABLED_DOMAINS = 'workstation.awal.com';

    try {
      const flags = getExtensionFlags('user_123');
      const dk = flags.domains.find(d => d.host === 'workstation.awal.com');
      expect(dk?.mode).toBe('off');
      expect(getMatchingDomainFlag('app.workstation.awal.com')?.mode).toBe(
        'off'
      );
    } finally {
      if (originalDisabledDomains === undefined) {
        delete process.env.EXTENSION_DISABLED_DOMAINS;
      } else {
        process.env.EXTENSION_DISABLED_DOMAINS = originalDisabledDomains;
      }
    }
  });

  it('does not support DistroKid, whose terms bar outside software', async () => {
    expect(getMatchingDomainFlag('distrokid.com')).toBeUndefined();
    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL('https://distrokid.com/new'),
      pageTitle: 'Upload Music',
    });
    expect(summary).toMatchObject({ status: 'unsupported', entities: [] });
  });

  it('includes AWAL and Kosign domains', () => {
    const flags = getExtensionFlags('user_123');
    const awal = flags.domains.find(d => d.host === 'workstation.awal.com');
    const kosign = flags.domains.find(d => d.host === 'app.kosignmusic.com');
    expect(awal).toEqual({
      host: 'workstation.awal.com',
      label: 'AWAL',
      mode: 'write',
    });
    expect(kosign).toEqual({
      host: 'app.kosignmusic.com',
      label: 'Kosign',
      mode: 'write',
    });
  });

  it('binds signed-in flags to the authenticated subject', () => {
    expect(getExtensionFlags('user_123')).toMatchObject({
      signedIn: true,
      subject: 'user_123',
    });
    expect(getExtensionFlags(null)).toMatchObject({
      signedIn: false,
      subject: null,
    });
  });

  it('treats unsupported pages as unsupported', async () => {
    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL('https://mail.google.com/mail/u/0/'),
      pageTitle: 'Home',
    });

    expect(summary).toMatchObject({
      subject: 'user_123',
      status: 'unsupported',
      context: {
        pageKind: 'unsupported',
        host: 'mail.google.com',
        statusLabel: 'Unsupported Page',
      },
      shellCopy: {
        title: 'Open A Supported Form',
      },
      suggestion: null,
    });
    expect(summary.entities).toEqual([]);
    expect(summary.discoverySuggestions).toEqual([]);
  });

  it.each(['workstation.awal.com', 'example.com'])(
    'returns an onboarding empty state without reading creator data for %s',
    async host => {
      mockGetSessionContext.mockImplementationOnce(async options => {
        if (options.requireProfile) throw new Error('Profile not found');
        return { profile: null };
      });
      const tab = new URL(`https://${host}/new?key=hidden#draft`);
      tab.username = 'fixture-user';
      tab.password = 'fixture-password';
      const params = new URLSearchParams({
        url: tab.href,
        subject: 'request-user',
      });
      const response = await GET(
        new Request(`https://jov.ie/api/extension/summary?${params}`)
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toMatchObject({
        subject: 'user_123',
        status: 'unsupported',
        context: { pageKind: 'unsupported', host, url: `https://${host}/new` },
        shellCopy: { body: expect.stringContaining('jov.ie/start') },
        suggestion: null,
        entities: [],
        discoverySuggestions: [],
      });
      expect(mockGetSessionContext).toHaveBeenCalledWith({
        clerkUserId: 'user_123',
        requireProfile: false,
      });
      expect(mockGetReleasesForProfile).not.toHaveBeenCalled();
      expect(mockDbSelect).not.toHaveBeenCalled();
    }
  );

  it('returns release-only context for an AWAL page', async () => {
    mockGetReleasesForProfile.mockResolvedValue([
      {
        id: 'release_123',
        title: 'Night Drive',
        artistNames: ['Night Shift'],
        artworkUrl: 'https://example.com/artwork.jpg',
        releaseDate: new Date('2026-02-20T00:00:00.000Z'),
        trackSummary: {
          primaryIsrc: 'USABC2600001',
        },
      },
    ]);

    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL('https://workstation.awal.com/new'),
      pageTitle: 'Upload Music',
    });

    expect(summary.status).toBe('ready');
    expect(summary.context).toEqual({
      pageKind: 'release',
      host: 'workstation.awal.com',
      url: 'https://workstation.awal.com/new',
      title: 'Upload Music',
      statusLabel: 'AWAL Project Form',
    });
    expect(summary.shellCopy).toEqual({
      title: 'Release Metadata Is Ready',
      body: 'Jovie pulled release details for Night Shift so you can review and autofill this form.',
    });
    expect(summary.discoverySuggestions).toEqual([]);
    expect(summary.entities).toHaveLength(1);
    expect(summary.suggestion).toMatchObject({
      id: 'release_123',
      primaryAction: {
        kind: 'copy',
      },
    });
  });

  it('returns release context for an AWAL page', async () => {
    mockGetReleasesForProfile.mockResolvedValue([
      {
        id: 'release_456',
        title: 'Midnight',
        artistNames: ['Night Shift'],
        artworkUrl: null,
        releaseDate: new Date('2026-03-15T00:00:00.000Z'),
        trackSummary: null,
      },
    ]);

    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL('https://workstation.awal.com/project/new-create'),
      pageTitle: 'Create New Project',
    });

    expect(summary.status).toBe('ready');
    expect(summary.context.pageKind).toBe('release');
    expect(summary.context.statusLabel).toBe('AWAL Project Form');
    expect(summary.entities).toHaveLength(1);
  });

  it('returns release context for a Kosign page', async () => {
    mockGetReleasesForProfile.mockResolvedValue([
      {
        id: 'release_789',
        title: 'Sunrise',
        artistNames: ['Night Shift'],
        artworkUrl: null,
        releaseDate: null,
        trackSummary: null,
      },
    ]);

    const summary = await buildExtensionSummary({
      subject: 'user_123',
      pageUrl: new URL('https://app.kosignmusic.com/catalog/work-submission/1'),
      pageTitle: 'Work Submission',
    });

    expect(summary.status).toBe('ready');
    expect(summary.context.pageKind).toBe('release');
    expect(summary.context.statusLabel).toBe('Kosign Work Submission');
    expect(summary.entities).toHaveLength(1);
  });
});
