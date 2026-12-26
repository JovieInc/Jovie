import { getTableName } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  selectMock,
  matchRows,
  surfaceRows,
  sourceRows,
  removalLinksMock,
  reconcileMock,
} = vi.hoisted(() => ({
  selectMock: vi.fn(),
  matchRows: [] as Record<string, unknown>[],
  surfaceRows: [] as Record<string, unknown>[],
  sourceRows: [] as Record<string, unknown>[],
  removalLinksMock: vi.fn(),
  reconcileMock: vi.fn(),
}));

vi.mock('./removal-data', () => ({
  loadPresenceRemovalLinks: removalLinksMock,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { select: selectMock } }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({ profileMonitoringLimit: 10 }),
}));
vi.mock('@/lib/profile-surfaces/reconciliation', () => ({
  reconcileProfileSurfaces: reconcileMock,
}));
vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://jov.ie' },
}));

import { loadProfilesWorkspaceData } from './data';

const avatars: Record<string, unknown>[] = [];
const artistUrl = 'https://play.anghami.com/artist/1754494';
const reference = 'https://is1-ssl.mzstatic.com/image/reference.jpg';
const sourcePhoto = 'https://artwork.anghcdn.co/profile-observation.jpg';
const surface = {
  id: 'surface-anghami',
  creatorProfileId: 'profile-1',
  kind: 'dsp',
  platform: 'anghami',
  externalId: '1754494',
  url: artistUrl,
  canonicalUrl: artistUrl,
  normalizedUrl: artistUrl,
  displayName: 'Vale Orchard',
  handle: null,
  qualificationStatus: 'qualified',
  isOfficial: true,
  availability: 'eligible',
  identityConfidence: null,
  metadata: {},
  lastObservedAt: null,
  retiredAt: null,
};

describe('profile workspace DSP portrait provenance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    avatars.length = 0;
    matchRows.splice(0, matchRows.length);
    sourceRows.splice(0, sourceRows.length);
    removalLinksMock.mockResolvedValue([]);
    surfaceRows.splice(0, surfaceRows.length, surface);
    reconcileMock.mockResolvedValue(undefined);
    selectMock.mockImplementation((fields?: Record<string, unknown>) => ({
      from: (table: Parameters<typeof getTableName>[0]) => {
        const name = getTableName(table);
        const rows =
          name === 'creator_profiles'
            ? [
                fields && 'location' in fields
                  ? { displayName: null, location: null }
                  : {
                      username: 'vale-example',
                      displayName: 'Vale Orchard',
                      avatarUrl: 'https://cdn.jov.ie/vale-example.jpg',
                      isPublic: true,
                    },
              ]
            : name === 'creator_avatar_candidates'
              ? avatars
              : name === 'profile_surfaces'
                ? surfaceRows
                : name === 'dsp_artist_matches'
                  ? matchRows
                  : name === 'profile_surface_sources'
                    ? sourceRows
                    : [];
        // Return only selected columns, so missing provenance in SELECT fails.
        const projected = fields
          ? rows.map(row =>
              Object.fromEntries(
                Object.keys(fields).map(key => [
                  key,
                  (row as Record<string, unknown>)[key],
                ])
              )
            )
          : rows;
        const query = Promise.resolve(projected);
        return Object.assign(query, {
          where: () => query,
          limit: () => query,
          orderBy: () => query,
          innerJoin: () => query,
        });
      },
    }));
  });

  it.each([
    ['spotify', 'open.spotify.com/artist/vale', 'i.scdn.co'],
    [
      'apple_music',
      'music.apple.com/us/artist/vale/123',
      'is1-ssl.mzstatic.com',
    ],
    ['deezer', 'deezer.com/artist/123', 'cdn-images.dzcdn.net'],
    ['instagram', 'instagram.com/vale.example', 'scontent.cdninstagram.com'],
    ['tiktok', 'tiktok.com/@vale.example', 'p16.tiktokcdn.com'],
    ['youtube', 'youtube.com/@vale.example', 'yt3.ggpht.com'],
    ['twitter', 'x.com/vale-example', 'pbs.twimg.com'],
    ['linktree', 'linktr.ee/vale-example', 'ugc.linktr.ee'],
  ])(
    'reads only the exact stored %s account portrait',
    async (platform, path, host) => {
      const url = 'https://' + path;
      const avatarUrl = 'https://' + host + '/example.jpg';
      surfaceRows[0] = {
        ...surface,
        platform,
        url,
        normalizedUrl: url,
        canonicalUrl: url,
      };
      const updatedAt = new Date('2026-09-01T00:00:00Z');
      const candidate = {
        sourcePlatform: platform,
        sourceUrl: url + '/',
        avatarUrl,
        updatedAt,
      };
      avatars.push(
        {
          ...candidate,
          sourceUrl: url + '-other',
          avatarUrl: 'https://example.invalid/wrong',
        },
        candidate
      );
      const data = await loadProfilesWorkspaceData({
        clerkUserId: 'owner',
        databaseUserId: 'owner',
        profileId: 'profile',
      });
      expect(data.rows[0]).toMatchObject({
        identityPhoto: {
          kind: 'profile',
          url: avatarUrl,
          verified: false,
          observedAt: updatedAt.toISOString(),
        },
      });
    }
  );

  it('uses an exact DSP name/photo and never assigns it to another artist on the same platform', async () => {
    surfaceRows.splice(
      0,
      surfaceRows.length,
      {
        ...surface,
        id: 'surface-a',
        platform: 'spotify',
        externalId: 'a',
        url: 'https://open.spotify.com/artist/a',
        displayName: 'Spotify',
        handle: 'Spotify',
      },
      {
        ...surface,
        id: 'surface-b',
        platform: 'spotify',
        externalId: 'b',
        url: 'https://open.spotify.com/artist/b',
        displayName: 'Spotify',
        handle: 'Spotify',
      }
    );
    matchRows.push({
      providerId: 'spotify',
      externalArtistId: 'a',
      externalArtistUrl: 'https://open.spotify.com/artist/a',
      externalArtistName: 'Actual Source Name',
      externalArtistImageUrl: 'https://i.scdn.co/image/actual-a.jpg',
      matchSource: 'isrc_discovery',
      updatedAt: new Date('2026-10-07T00:00:00Z'),
    });
    const data = await loadProfilesWorkspaceData({
      clerkUserId: 'owner',
      databaseUserId: 'owner',
      profileId: 'profile',
    });
    expect(data.rows.find(row => row.id === 'surface-a')).toMatchObject({
      label: 'Actual Source Name',
      handle: null,
      identityPhoto: {
        url: 'https://i.scdn.co/image/actual-a.jpg',
        kind: 'profile',
        verified: false,
      },
    });
    expect(data.rows.find(row => row.id === 'surface-b')).toMatchObject({
      label: 'Spotify',
      handle: null,
      identityPhoto: { url: null, kind: 'missing' },
    });
    expect(data.providerAvailable).toBe(false);
    expect(reconcileMock).toHaveBeenCalledWith('profile');
  });

  it('keeps real handles and source metadata while search is unavailable', async () => {
    surfaceRows.splice(0, surfaceRows.length, {
      ...surface,
      id: 'social',
      kind: 'social',
      platform: 'instagram',
      displayName: 'Profile Label',
      handle: '@actual',
      metadata: { ogImage: 'https://cdn.example.com/artwork.jpg' },
    });
    const data = await loadProfilesWorkspaceData({
      clerkUserId: 'owner',
      databaseUserId: 'owner',
      profileId: 'profile',
    });
    expect(data.rows[0]).toMatchObject({
      label: 'Profile Label',
      handle: '@actual',
      rank: null,
      identityPhoto: { kind: 'generic', verified: false },
    });
    expect(data.providerAvailable).toBe(false);
  });

  it.each([
    ['musicfetch', reference, null],
    ['isrc_discovery', sourcePhoto, sourcePhoto],
  ])(
    'projects %s photo evidence through the actual workspace loader',
    async (matchSource, image, expected) => {
      matchRows.push({
        providerId: 'anghami',
        externalArtistId: '1754494',
        externalArtistUrl: artistUrl,
        externalArtistName: 'Vale Orchard',
        externalArtistImageUrl: image,
        matchSource,
        updatedAt: new Date('2026-04-12T02:06:27.166Z'),
      });
      const data = await loadProfilesWorkspaceData({
        clerkUserId: 'clerk-1',
        databaseUserId: 'user-1',
        profileId: 'profile-1',
      });
      const row = data.rows.find(item => item.id === 'surface-anghami');
      if (row?.rowType !== 'surface')
        throw new Error('Expected an Anghami surface');
      expect(row.identityPhoto).toMatchObject({
        url: expected,
        verified: false,
      });
      expect(row?.url).toBe(artistUrl);
    }
  );
  it('projects only the authenticated saved-link target through selected source provenance', async () => {
    sourceRows.push({
      surfaceId: surface.id,
      sourceType: 'social_link',
      sourceRefId: 'saved-link',
    });
    sourceRows.push({
      surfaceId: surface.id,
      sourceType: 'identity_link',
      sourceRefId: 'retained-evidence',
    });
    removalLinksMock.mockResolvedValue([
      {
        id: 'saved-link',
        creatorProfileId: 'profile-1',
        url: artistUrl,
        version: 7,
        isActive: true,
        state: 'active',
      },
    ]);
    const data = await loadProfilesWorkspaceData({
      clerkUserId: 'owner',
      databaseUserId: 'db-owner',
      profileId: 'profile-1',
    });
    expect(removalLinksMock).toHaveBeenCalledWith('profile-1', 'owner');
    expect(data.rows.find(row => row.id === surface.id)).toMatchObject({
      url: artistUrl,
      removalTarget: { linkId: 'saved-link', url: artistUrl, version: 7 },
    });
  });
});
