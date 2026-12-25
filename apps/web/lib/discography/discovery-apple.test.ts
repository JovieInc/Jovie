// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearDspCaches } from '@/lib/dsp-enrichment/cache';
import { discoverLinksForRelease, discoverLinksForReleases } from './discovery';

const { tracks, fallback } = vi.hoisted(() => ({
  tracks: vi.fn(),
  fallback: vi.fn(),
}));
vi.mock('./discovery-tracks', () => ({ getDiscoveryTracksForRelease: tracks }));
vi.mock('@/lib/dsp-enrichment/providers/apple-music-auth', () => ({
  isAppleMusicConfigured: () => true,
  clearAppleMusicTokenCache: vi.fn(),
  getAppleMusicAuthHeaders: async () => ({}),
}));
vi.mock('@/lib/cache/releases', () => ({
  invalidateSmartLinkContentCache: vi.fn(),
}));
vi.mock('./artist-queries', () => ({
  processProviderRecordingArtistCredits: vi.fn(),
}));
vi.mock('./queries', () => ({
  getReleaseById: vi.fn(),
  upsertProviderLink: vi.fn(),
  setRecordingPreviewResolutionByIsrc: vi.fn(),
}));
vi.mock('./provider-links', () => ({
  lookupAppleMusicByIsrc: fallback,
  lookupDeezerByIsrc: async () => null,
  lookupSpotifyByIsrc: async () => null,
  buildSearchUrl: () => null,
}));
vi.mock('./musicfetch', () => ({ isMusicfetchAvailable: () => false }));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzRecordingUrlRels: async () => [],
}));
vi.mock('@/lib/music-resolver/in-house-sources', () => ({
  linksFromRelations: () => [],
}));

const ids = Array.from(
  { length: 50 },
  (_, i) => 'USABC' + String(i).padStart(7, '0')
);
const song = (isrc: string) => ({
  id: isrc,
  attributes: { isrc, url: 'https://music.apple.com/us/album/' + isrc },
});
const track = (isrc: string) => ({
  id: isrc,
  isrc,
  title: 'Test',
  creatorProfileId: 'creator',
});
const requests: string[][] = [];
let rejected: string | undefined;
let missing: string | undefined;

beforeEach(() => {
  clearDspCaches();
  requests.length = 0;
  rejected = undefined;
  missing = undefined;
  fallback.mockReset().mockResolvedValue(null);
  tracks.mockReset().mockResolvedValue(ids.map(track));
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    const batch = url.searchParams.get('filter[isrc]')!.split(',');
    requests.push(batch);
    if (rejected && batch.includes(rejected))
      return new Response(null, { status: 400 });
    return Response.json({
      data: batch
        .filter(id => id !== missing)
        .reverse()
        .map(song),
    });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearDspCaches();
});

it('maps 50 reversed song results back to recording order with two requests', async () => {
  const result = await discoverLinksForRelease('album', [], {
    maxRecordings: 50,
  });
  expect(result.recordings.map(r => r.destinations[0]?.url)).toEqual(
    ids.map(id => song(id).attributes.url)
  );
  expect(requests).toHaveLength(2);
  expect(requests).toEqual([ids.slice(0, 25), ids.slice(25)]);
});

it('batches across 50 single releases while preserving release order', async () => {
  vi.useFakeTimers();
  tracks.mockImplementation(async (id: string) => [track(id)]);
  const work = discoverLinksForReleases(
    ids.map(releaseId => ({ releaseId, existingProviders: [] }))
  );
  await vi.runAllTimersAsync();
  const results = await work;
  expect(results.map(r => r.discovered[0]?.url)).toEqual(
    ids.map(id => song(id).attributes.url)
  );
  expect(requests).toHaveLength(2);
});

it('isolates a rejected ISRC, falls back for omitted songs and keeps later batches', async () => {
  rejected = ids[7];
  missing = ids[18];
  const result = await discoverLinksForRelease('album', [], {
    maxRecordings: 50,
  });
  expect(fallback.mock.calls.map(([id]) => id)).toEqual([rejected, missing]);
  expect(result.recordings.map(r => r.status)).toEqual(
    ids.map(id =>
      id === rejected || id === missing ? 'unresolved' : 'review_required'
    )
  );
  expect(requests.at(-1)).toEqual(ids.slice(25));
});

it('groups duplicates, keeps invalid rows in place and respects the search cap', async () => {
  tracks.mockResolvedValue([
    track(ids[0]!),
    track('invalid'),
    { ...track(ids[0]!.toLowerCase()), id: 'duplicate' },
    track(ids[1]!),
  ]);
  const result = await discoverLinksForRelease('album', [], {
    maxRecordings: 1,
  });
  expect(requests).toEqual([[ids[0]]]);
  expect(result.recordings[0]?.trackIds).toEqual([ids[0], 'duplicate']);
  expect(result.recordings.map(r => r.status)).toEqual([
    'review_required',
    'unknown',
    'unsearched',
  ]);
});

it('keeps the first match and caches only requested songs in their storefront', async () => {
  const first = ids[0]!;
  const other = ids[1]!;
  tracks.mockResolvedValue([track(first)]);
  const fetchMock = vi.fn(async () =>
    Response.json({
      data: [
        null,
        song(other),
        song(first),
        {
          ...song(first),
          id: 'alternate',
          attributes: {
            isrc: first,
            url: 'https://music.apple.com/us/album/alternate',
          },
        },
      ],
    })
  );
  vi.stubGlobal('fetch', fetchMock);
  const result = await discoverLinksForRelease('album');
  expect(result.discovered[0]?.url).toBe(song(first).attributes.url);
  await discoverLinksForRelease('album');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await discoverLinksForRelease('album', [], { storefront: 'gb' });
  tracks.mockResolvedValue([track(other)]);
  await discoverLinksForRelease('other');
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('retries authentication once without splitting the batch into individual requests', async () => {
  tracks.mockResolvedValue(ids.slice(0, 25).map(track));
  const fetchMock = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  await discoverLinksForRelease('album');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fallback.mock.calls.map(([id]) => id)).toEqual(ids.slice(0, 25));
});
