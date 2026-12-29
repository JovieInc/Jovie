import { describe, expect, it } from 'vitest';
import {
  anonymous,
  memory,
  ORIGIN,
  release,
} from '@/tests/helpers/smart-link-mvp';
import {
  firstServedCanonical,
  type PublicRouteRead,
  type RecordingAppearance,
  recordingRoutes,
  routePath,
} from './canonical-route';
import { createSmartLink } from './create-link';
import type {
  ResolvedRelease,
  SmartLinkResolver,
  SmartLinkStore,
} from './types';

/** JOV-16989: canonical reuse only returns a page that serves this recording. */

const NOW = new Date('2026-12-24T00:00:00.000Z');
const ISRC = 'QZES82018731';
const TRACK_URL = 'https://open.spotify.com/track/3Pz9wTm4Yzj0x1nmV2hPMR';
const RIGHT_SPOTIFY = 'https://open.spotify.com/album/5YkdYrO76wLf0fl62y5rSQ';
const WRONG_SPOTIFY = 'https://open.spotify.com/album/0wrongEditionAlbum00';

function resolved(overrides: Partial<ResolvedRelease> = {}): ResolvedRelease {
  return release({
    title: 'Never Say a Word',
    artist: 'Tim White',
    isrc: ISRC,
    providerKey: 'spotify:3Pz9wTm4Yzj0x1nmV2hPMR',
    providers: [{ key: 'spotify', label: 'Spotify', url: TRACK_URL }],
    ...overrides,
  });
}

function trackResolver(
  calls: { n: number },
  value: ResolvedRelease = resolved()
): SmartLinkResolver {
  const fail = async () => ({
    ok: false as const,
    code: 'NOT_FOUND' as const,
    retryable: false,
  });
  return {
    async resolveTrackUrl() {
      calls.n += 1;
      return { ok: true, value };
    },
    async resolveIsrc() {
      calls.n += 1;
      return { ok: true, value };
    },
    resolveAlbumUrl: fail,
    resolveAlbumUpc: fail,
    searchTracks: fail,
    resolveArtist: fail,
  };
}

function appearance(
  overrides: Partial<RecordingAppearance> & {
    readonly releaseId: string;
    readonly releaseSlug: string;
  }
): RecordingAppearance {
  return {
    recordingId: 'rec-nsaw',
    username: 'tim',
    trackSlug: 'never-say-a-word',
    totalTracks: 1,
    releaseDate: new Date('2018-06-01T00:00:00.000Z'),
    ...overrides,
  };
}

function read(
  overrides: Partial<PublicRouteRead> & {
    readonly type: PublicRouteRead['type'];
    readonly id: string;
  }
): PublicRouteRead {
  return {
    releaseId: overrides.type === 'release' ? overrides.id : null,
    title: 'Never Say a Word',
    artist: 'Tim White',
    artworkUrl: null,
    releaseDate: new Date('2018-06-01T00:00:00.000Z'),
    providerLinks: [],
    ...overrides,
  };
}

/**
 * A store whose findCanonical runs the production selection over a fixture
 * catalog (ISRC → recording appearances) and a fixture public page reader.
 */
function catalogStore(
  appearances: readonly RecordingAppearance[],
  pages: Record<string, PublicRouteRead | null>
) {
  const base = memory();
  const reads: string[] = [];
  const store: SmartLinkStore = {
    ...base.store,
    async findCanonical(input) {
      const named =
        input.isrc === ISRC ||
        input.providerKeys?.includes('spotify:3Pz9wTm4Yzj0x1nmV2hPMR');
      if (!named) return null;
      const ids = [...new Set(appearances.map(row => row.recordingId))];
      return firstServedCanonical(
        recordingRoutes(ids, appearances),
        async route => {
          reads.push(routePath(route));
          return pages[routePath(route)] ?? null;
        },
        ORIGIN,
        NOW
      );
    },
  };
  return { ...base, store, reads };
}

function input(
  store: SmartLinkStore,
  calls: { n: number },
  value?: ResolvedRelease
) {
  return {
    query: TRACK_URL,
    origin: ORIGIN,
    actor: anonymous,
    store,
    resolver: trackResolver(calls, value),
    now: NOW,
    allocateCode: () => 'nsaw2345',
  };
}

describe('JOV-16989 canonical reuse returns only a page that serves the recording', () => {
  it('fresh unclaimed: creates one /l/ link for the recording with its own destination', async () => {
    const db = catalogStore([], {});
    const calls = { n: 0 };
    const result = await createSmartLink(input(db.store, calls));
    expect(result).toMatchObject({
      status: 'created',
      code: 'nsaw2345',
      shortUrl: `${ORIGIN}/l/nsaw2345`,
      pageUrl: `${ORIGIN}/l/nsaw2345`,
      claimed: false,
      providers: [{ key: 'spotify', url: TRACK_URL }],
    });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]?.isrc).toBe(ISRC);
  });

  it('same-row retry: returns the same /l/ link without resolving or writing again', async () => {
    const db = catalogStore([], {});
    const calls = { n: 0 };
    const first = await createSmartLink(input(db.store, calls));
    const again = await createSmartLink(input(db.store, calls));
    expect(again).toMatchObject({
      status: 'existing',
      code: first.code,
      shortUrl: first.shortUrl,
      providers: [{ key: 'spotify', url: TRACK_URL }],
    });
    expect(calls.n).toBe(1);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]?.isrc).toBe(ISRC);
  });

  it('claimed reuse: returns the release page the public reader serves for this recording', async () => {
    const db = catalogStore(
      [appearance({ releaseId: 'rel-nsaw', releaseSlug: 'never-say-a-word' })],
      {
        '/tim/never-say-a-word': read({
          type: 'release',
          id: 'rel-nsaw',
          providerLinks: [
            { providerId: 'spotify', url: RIGHT_SPOTIFY },
            { providerId: 'youtube', url: 'https://www.youtube.com/watch?v=x' },
          ],
        }),
      }
    );
    const calls = { n: 0 };
    const result = await createSmartLink(input(db.store, calls));
    expect(result).toMatchObject({
      status: 'existing',
      shortUrl: `${ORIGIN}/tim/never-say-a-word`,
      pageUrl: `${ORIGIN}/tim/never-say-a-word`,
      claimed: true,
      claimUrl: null,
      title: 'Never Say a Word',
    });
    expect(result.providers?.map(provider => provider.url)).toContain(
      RIGHT_SPOTIFY
    );
    expect(calls.n).toBe(0);
    expect(db.rows).toHaveLength(0);
  });

  it('invalid canonical: a public ISRC row whose page does not serve falls back to a durable /l/ link', async () => {
    const db = catalogStore(
      [
        appearance({
          releaseId: 'rel-dup',
          releaseSlug: 'never-say-a-word-2',
        }),
      ],
      { '/tim/never-say-a-word-2': null }
    );
    const calls = { n: 0 };
    const result = await createSmartLink(input(db.store, calls));
    expect(result).toMatchObject({
      status: 'created',
      shortUrl: `${ORIGIN}/l/nsaw2345`,
      claimed: false,
      providers: [{ key: 'spotify', url: TRACK_URL }],
    });
    expect(result.shortUrl).not.toContain('never-say-a-word-2');
    expect(db.reads).toContain('/tim/never-say-a-word-2');
    expect(db.rows[0]?.isrc).toBe(ISRC);

    const retry = await createSmartLink(input(db.store, calls));
    expect(retry).toMatchObject({
      status: 'existing',
      shortUrl: result.shortUrl,
      providers: [{ key: 'spotify', url: TRACK_URL }],
    });
    expect(db.rows).toHaveLength(1);
  });

  it('two parent releases: picks the later edge, the only one with a playable provider', async () => {
    const db = catalogStore(
      [
        appearance({
          releaseId: 'rel-ep',
          releaseSlug: 'early-ep',
          totalTracks: 4,
          releaseDate: new Date('2018-01-01T00:00:00.000Z'),
        }),
        appearance({
          releaseId: 'rel-album',
          releaseSlug: 'the-album',
          totalTracks: 12,
          releaseDate: new Date('2019-01-01T00:00:00.000Z'),
        }),
      ],
      {
        '/tim/early-ep/never-say-a-word': read({
          type: 'track',
          id: 'rec-nsaw',
          releaseId: 'rel-ep',
          providerLinks: [],
        }),
        '/tim/the-album/never-say-a-word': read({
          type: 'track',
          id: 'rec-nsaw',
          releaseId: 'rel-album',
          providerLinks: [{ providerId: 'spotify', url: RIGHT_SPOTIFY }],
        }),
      }
    );
    const calls = { n: 0 };
    const result = await createSmartLink(input(db.store, calls));
    expect(result).toMatchObject({
      status: 'existing',
      pageUrl: `${ORIGIN}/tim/the-album/never-say-a-word`,
      shortUrl: `${ORIGIN}/tim/the-album/never-say-a-word`,
      claimed: true,
      providers: [{ key: 'spotify', url: RIGHT_SPOTIFY }],
    });
    expect(db.reads).toEqual([
      '/tim/early-ep/never-say-a-word',
      '/tim/the-album/never-say-a-word',
    ]);
    expect(db.rows).toHaveLength(0);
  });

  it('same-slug shadow: a page serving another edition is never returned', async () => {
    const db = catalogStore(
      [
        appearance({
          recordingId: 'rec-remix',
          releaseId: 'rel-remix',
          releaseSlug: 'never-say-a-word',
        }),
      ],
      {
        '/tim/never-say-a-word': read({
          type: 'release',
          id: 'rel-original',
          providerLinks: [{ providerId: 'spotify', url: WRONG_SPOTIFY }],
        }),
        '/tim/never-say-a-word/never-say-a-word': read({
          type: 'track',
          id: 'rec-original',
          releaseId: 'rel-original',
          providerLinks: [{ providerId: 'spotify', url: WRONG_SPOTIFY }],
        }),
      }
    );
    const calls = { n: 0 };
    const result = await createSmartLink(input(db.store, calls));
    expect(result).toMatchObject({
      status: 'created',
      shortUrl: `${ORIGIN}/l/nsaw2345`,
      claimed: false,
      providers: [{ key: 'spotify', url: TRACK_URL }],
    });
    expect(JSON.stringify(result)).not.toContain(WRONG_SPOTIFY);
    expect(db.rows[0]?.isrc).toBe(ISRC);
  });

  it('an unreleased page is not a canonical match', async () => {
    const db = catalogStore(
      [appearance({ releaseId: 'rel-nsaw', releaseSlug: 'never-say-a-word' })],
      {
        '/tim/never-say-a-word': read({
          type: 'release',
          id: 'rel-nsaw',
          releaseDate: new Date('2027-03-01T00:00:00.000Z'),
          providerLinks: [{ providerId: 'spotify', url: RIGHT_SPOTIFY }],
        }),
      }
    );
    const result = await createSmartLink(input(db.store, { n: 0 }));
    expect(result).toMatchObject({
      status: 'created',
      shortUrl: `${ORIGIN}/l/nsaw2345`,
    });
  });
});
