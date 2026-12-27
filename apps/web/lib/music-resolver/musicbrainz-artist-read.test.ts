// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MusicBrainzError } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { resolvePublicMusic } from './public-read';

const mocks = vi.hoisted(() => ({
  name: vi.fn(),
  url: vi.fn(),
  id: vi.fn(),
  fallback: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => mocks }));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  matchMusicBrainzArtistByName: mocks.name,
  lookupMusicBrainzArtistsByUrl: mocks.url,
  getMusicBrainzArtist: mocks.id,
}));
vi.mock('@/lib/agent-acquisition/artist-resolution', () => ({
  resolveAgentArtist: mocks.fallback,
}));
vi.mock('./resolve-parity.server', () => ({ scheduleResolveParity: vi.fn() }));

const id = '056e4f3e-d505-4dad-8ec1-d04f521cbb56';
const name = 'Daft Punk';
const spotify = 'https://open.spotify.com/artist/4tZwfgrHOc3mvqYlEYSvVi';
const apple = 'https://music.apple.com/us/artist/daft-punk/5468295';
const artist = { id, name };
const read = (input: string) => resolvePublicMusic({ kind: 'artist', input });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ results: [] }))
  );
  mocks.name.mockRejectedValue(new Error('circuit open'));
  mocks.url.mockRejectedValue(
    new MusicBrainzError('slow', undefined, 'TIMEOUT')
  );
  mocks.id.mockRejectedValue(new Error('offline'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  [spotify, 'spotify', spotify],
  [apple, 'apple_music', 'https://music.apple.com/us/artist/5468295'],
])(
  'returns only the canonical provider link for %s',
  async (input, provider, url) => {
    mocks.fallback.mockResolvedValue({
      status: 'resolved',
      artist: { display_name: name, provider, source_url: url },
    });
    expect(await read(input)).toMatchObject({
      status: 'resolved',
      artist: name,
      mbid: null,
      links: [{ provider, url, provenance: 'input_url' }],
      degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
    });
    expect(mocks.fallback).toHaveBeenCalledWith({ input }, undefined);
    expect(mocks.set).not.toHaveBeenCalled();
  }
);

it('keeps even one ranked result ambiguous when rate limited', async () => {
  mocks.name.mockRejectedValue(
    new MusicBrainzError('quota', 429, 'RATE_LIMITED')
  );
  mocks.fallback.mockResolvedValue({
    status: 'ambiguous_artist',
    candidates: [{ display_name: name, source_url: spotify }],
  });
  expect(await read(name)).toMatchObject({
    status: 'ambiguous',
    links: [],
    candidates: [{ title: name, url: spotify }],
    degraded: [{ source: 'musicbrainz', reason: 'rate_limited' }],
  });
  expect(mocks.set).not.toHaveBeenCalled();
});

it.each([id, spotify, name])(
  'keeps an outage retryable without another source for %s',
  async input => {
    mocks.fallback.mockResolvedValue({
      status: 'error',
      code: 'UPSTREAM_FAILURE',
    });
    expect(await read(input)).toMatchObject({
      error: { code: 'UPSTREAM_FAILURE', retryable: true },
    });
    if (input === id) expect(mocks.fallback).not.toHaveBeenCalled();
  }
);

it.each([id, spotify, name])(
  'reuses fresh then stale MusicBrainz evidence for %s',
  async input => {
    vi.useFakeTimers({ toFake: ['Date'] });
    mocks.name.mockResolvedValueOnce({ status: 'found', artist });
    mocks.url.mockResolvedValueOnce([artist]);
    mocks.id.mockResolvedValueOnce(artist);
    const first = await read(input);
    expect(first).toMatchObject({ status: 'resolved', mbid: id });
    const [key, entry] = mocks.set.mock.calls[0]!;
    mocks.get.mockImplementation(async k => (k === key ? entry : null));
    expect(await read(input)).toEqual(first);
    vi.advanceTimersByTime(86400001);
    expect(await read(input)).toMatchObject({
      ...first,
      degraded: [{ source: 'musicbrainz', reason: 'stale' }],
    });
    expect(mocks.set).toHaveBeenCalledTimes(1);
    expect(mocks.fallback).not.toHaveBeenCalled();
  }
);

it('does not retain a clean miss', async () => {
  mocks.name.mockResolvedValue({ status: 'none' });
  expect(await read(name)).toMatchObject({ status: 'no_match' });
  expect(mocks.set).not.toHaveBeenCalled();
});

it('does not start a fallback after caller cancellation', async () => {
  const controller = new AbortController();
  mocks.url.mockImplementationOnce(() => {
    controller.abort();
    throw new Error('cancelled');
  });
  expect(
    await resolvePublicMusic(
      { kind: 'artist', input: spotify },
      controller.signal
    )
  ).toMatchObject({ error: { code: 'CANCELLED' } });
  expect(mocks.fallback).not.toHaveBeenCalled();
});

it('keeps the live answer when Redis fails', async () => {
  mocks.get.mockRejectedValue(new Error('offline'));
  mocks.set.mockRejectedValue(new Error('offline'));
  mocks.id.mockResolvedValue(artist);
  expect(await read(id)).toMatchObject({ status: 'resolved', mbid: id });
  expect(mocks.fallback).not.toHaveBeenCalled();
});
