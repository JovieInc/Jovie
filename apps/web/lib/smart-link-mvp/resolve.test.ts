import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveCreation = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));

vi.mock('@/lib/music-resolver/smart-link', () => ({
  resolveSmartLinkCreation: resolveCreation,
}));

import { createSmartLinkResolver } from './resolve';

const TRACK = 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r';
const ARTIST = 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb';

describe('createSmartLinkResolver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shares the link deadline across search and URL resolution and cancels late reads', async () => {
    vi.useFakeTimers();
    try {
      const resolver = createSmartLinkResolver();
      resolveCreation.mockImplementationOnce(async () => {
        await new Promise(resolve => setTimeout(resolve, 12_000));
        return {
          status: 'choices',
          candidates: [{ url: TRACK, title: 'Creep', artist: 'Radiohead' }],
        };
      });
      const search = resolver.searchTracks('Radiohead - Creep');
      await vi.advanceTimersByTimeAsync(12_000);
      expect(await search).toMatchObject({ ok: true, value: [{ url: TRACK }] });
      resolveCreation.mockImplementationOnce(async () => {
        await new Promise(resolve => setTimeout(resolve, 19_000));
        return { status: 'not_found' };
      });
      const result = resolver.resolveTrackUrl(TRACK);
      await vi.advanceTimersByTimeAsync(8_000);
      expect(resolveCreation.mock.calls[1][2]?.aborted).toBe(true);
      const failure = { ok: false, code: 'UPSTREAM_FAILURE', retryable: true };
      await expect(result).resolves.toEqual(failure);
      await expect(resolver.resolveTrackUrl(TRACK)).resolves.toEqual(failure);
      expect(resolveCreation).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('maps a resolved track URL and ISRC', async () => {
    resolveCreation.mockResolvedValue({
      status: 'resolved',
      title: 'Creep',
      artist: 'Radiohead',
      isrc: 'GBAYE9200070',
      upc: null,
      providers: [
        { key: 'spotify', url: TRACK },
        {
          key: 'apple_music',
          url: 'https://music.apple.com/us/song/creep/1679849823',
        },
      ],
    });
    const resolver = createSmartLinkResolver();
    const byUrl = await resolver.resolveTrackUrl(TRACK);
    expect(byUrl).toMatchObject({
      ok: true,
      value: {
        title: 'Creep',
        artist: 'Radiohead',
        providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
      },
    });
    const byIsrc = await resolver.resolveIsrc('GBAYE9200070');
    expect(byIsrc.ok).toBe(true);
  });

  it('maps upstream and empty-provider failures', async () => {
    const resolver = createSmartLinkResolver();
    resolveCreation.mockResolvedValueOnce({ status: 'upstream_failure' });
    await expect(resolver.resolveTrackUrl(TRACK)).resolves.toMatchObject({
      ok: false,
      code: 'UPSTREAM_FAILURE',
      retryable: true,
    });
    resolveCreation.mockResolvedValueOnce({ status: 'not_found' });
    await expect(resolver.resolveIsrc('ZZZZZ0000000')).resolves.toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
      retryable: false,
    });
    resolveCreation.mockResolvedValueOnce({
      status: 'resolved',
      title: 'Empty',
      artist: 'None',
      isrc: null,
      upc: null,
      providers: [],
    });
    await expect(resolver.resolveTrackUrl(TRACK)).resolves.toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });
  });

  it('searches tracks into candidates or a single hit', async () => {
    const resolver = createSmartLinkResolver();
    resolveCreation.mockResolvedValueOnce({
      status: 'choices',
      candidates: [
        {
          title: 'Never Gonna Give You Up',
          artist: 'Rick Astley',
          url: TRACK,
        },
      ],
    });
    await expect(
      resolver.searchTracks(' never gonna give you up rick astley ')
    ).resolves.toMatchObject({
      ok: true,
      value: [
        { name: 'Never Gonna Give You Up', artist: 'Rick Astley', url: TRACK },
      ],
    });
    expect(resolveCreation).toHaveBeenLastCalledWith(
      {
        source: 'track_text',
        text: 'never gonna give you up rick astley',
      },
      undefined,
      expect.any(AbortSignal)
    );

    resolveCreation.mockResolvedValueOnce({
      status: 'choices',
      candidates: [
        {
          title: 'Creep',
          artist: 'Radiohead',
          url: TRACK,
        },
      ],
    });
    await expect(
      resolver.searchTracks('Radiohead - Creep')
    ).resolves.toMatchObject({
      ok: true,
      value: [{ name: 'Creep', artist: 'Radiohead', url: TRACK }],
    });

    resolveCreation.mockResolvedValueOnce({ status: 'not_found' });
    await expect(resolver.searchTracks('Radiohead - Creep')).resolves.toEqual({
      ok: true,
      value: [],
    });

    resolveCreation.mockResolvedValueOnce({ status: 'upstream_failure' });
    await expect(
      resolver.searchTracks('Radiohead - Creep')
    ).resolves.toMatchObject({ ok: false, code: 'UPSTREAM_FAILURE' });

    resolveCreation.mockResolvedValueOnce({
      status: 'resolved',
      title: 'Creep',
      artist: 'Radiohead',
      isrc: 'GBAYE9200070',
      upc: null,
      providers: [{ key: 'spotify', url: TRACK }],
    });
    await expect(
      resolver.searchTracks('Radiohead - Creep')
    ).resolves.toMatchObject({
      ok: true,
      value: [
        {
          id: TRACK,
          name: 'Creep',
          artist: 'Radiohead',
          release: {
            isrc: 'GBAYE9200070',
            providers: [{ key: 'spotify', url: TRACK }],
          },
        },
      ],
    });
  });

  it('resolves artists by URL, name, and choice lists', async () => {
    const resolver = createSmartLinkResolver();
    resolveCreation.mockResolvedValueOnce({
      status: 'resolved',
      title: null,
      artist: 'Radiohead',
      isrc: null,
      upc: null,
      providers: [{ key: 'spotify', url: ARTIST }],
    });
    await expect(resolver.resolveArtist(ARTIST)).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'resolved',
        release: { artist: 'Radiohead' },
      },
    });

    resolveCreation.mockResolvedValueOnce({
      status: 'choices',
      candidates: [{ title: 'Radiohead', artist: 'Radiohead', url: ARTIST }],
    });
    await expect(resolver.resolveArtist('Radiohead')).resolves.toMatchObject({
      ok: true,
      value: { status: 'choices' },
    });

    resolveCreation.mockResolvedValueOnce({ status: 'not_found' });
    await expect(resolver.resolveArtist('Nobody')).resolves.toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });

    resolveCreation.mockResolvedValueOnce({ status: 'upstream_failure' });
    await expect(resolver.resolveArtist('Nobody')).resolves.toMatchObject({
      ok: false,
      code: 'UPSTREAM_FAILURE',
    });
  });
});
