import { describe, expect, it, vi } from 'vitest';
import {
  firstServedCanonical,
  MAX_ROUTE_CHECKS,
  type PublicRouteRead,
  playableProviders,
  recordingRoutes,
  routePath,
  servesTarget,
} from './canonical-route';

const NOW = new Date('2026-12-24T00:00:00.000Z');
const PAST = new Date('2020-01-01T00:00:00.000Z');

function read(overrides: Partial<PublicRouteRead> = {}): PublicRouteRead {
  return {
    type: 'track',
    id: 'rec-1',
    releaseId: 'rel-1',
    title: 'Song',
    artist: 'Artist',
    artworkUrl: null,
    releaseDate: PAST,
    providerLinks: [
      { providerId: 'spotify', url: 'https://open.spotify.com/track/a' },
    ],
    ...overrides,
  };
}

const recording = {
  kind: 'recording' as const,
  recordingId: 'rec-1',
  releaseId: 'rel-1',
};

describe('canonical route selection', () => {
  it('orders a recording single first, then smaller and earlier releases, never the bare slug', () => {
    const routes = recordingRoutes(
      ['rec-1'],
      [
        {
          recordingId: 'rec-1',
          username: 'tim',
          releaseId: 'rel-album',
          releaseSlug: 'album',
          trackSlug: 'song',
          totalTracks: 10,
          releaseDate: PAST,
        },
        {
          recordingId: 'rec-1',
          username: 'tim',
          releaseId: 'rel-single',
          releaseSlug: 'song',
          trackSlug: 'song',
          totalTracks: 1,
          releaseDate: new Date('2021-01-01T00:00:00.000Z'),
        },
        {
          recordingId: 'rec-2',
          username: 'tim',
          releaseId: 'rel-other',
          releaseSlug: 'other',
          trackSlug: 'other',
          totalTracks: 1,
          releaseDate: PAST,
        },
      ]
    );
    expect(routes.map(candidate => routePath(candidate.route))).toEqual([
      '/tim/song',
      '/tim/song/song',
      '/tim/album/song',
    ]);
    expect(routes[0]?.target).toEqual({
      kind: 'release',
      releaseId: 'rel-single',
    });
  });

  it('matches only the exact recording on the exact release', () => {
    expect(servesTarget(read(), recording, NOW)).toBe(true);
    expect(servesTarget(read({ id: 'rec-other' }), recording, NOW)).toBe(false);
    expect(servesTarget(read({ releaseId: 'rel-2' }), recording, NOW)).toBe(
      false
    );
    expect(
      servesTarget(read({ type: 'release', id: 'rel-1' }), recording, NOW)
    ).toBe(false);
    expect(servesTarget(null, recording, NOW)).toBe(false);
  });

  it('requires a released page with a playable listening provider', () => {
    expect(
      servesTarget(
        read({ releaseDate: new Date('2027-01-01T00:00:00.000Z') }),
        recording,
        NOW
      )
    ).toBe(false);
    expect(servesTarget(read({ releaseDate: null }), recording, NOW)).toBe(
      false
    );
    expect(
      servesTarget(
        read({
          providerLinks: [
            {
              providerId: 'tiktok_sound',
              url: 'https://www.tiktok.com/music/a',
            },
            { providerId: 'spotify', url: 'javascript:alert(1)' },
            { providerId: 'not-a-provider', url: 'https://example.com' },
          ],
        }),
        recording,
        NOW
      )
    ).toBe(false);
  });

  it('keeps the first link per provider', () => {
    expect(
      playableProviders(
        read({
          providerLinks: [
            { providerId: 'spotify', url: 'https://open.spotify.com/track/a' },
            { providerId: 'spotify', url: 'https://open.spotify.com/track/b' },
          ],
        })
      )
    ).toEqual([
      {
        key: 'spotify',
        label: 'Spotify',
        url: 'https://open.spotify.com/track/a',
      },
    ]);
  });

  it('bounds page reads and skips repeated paths', async () => {
    const candidates = Array.from(
      { length: MAX_ROUTE_CHECKS + 3 },
      (_, index) => ({
        route: {
          username: 'tim',
          slug: `r${index % (MAX_ROUTE_CHECKS + 2)}`,
          trackSlug: null,
        },
        target: { kind: 'release' as const, releaseId: `rel-${index}` },
      })
    );
    const reader = vi.fn(async () => null);
    await expect(
      firstServedCanonical(candidates, reader, 'https://jov.ie', NOW)
    ).resolves.toBeNull();
    expect(reader).toHaveBeenCalledTimes(MAX_ROUTE_CHECKS);
  });
});
