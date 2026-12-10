// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveWaterfallUrl } from '@/lib/music-resolver/waterfall/adapters';
import { canonicalizeWaterfallUrl } from '@/lib/music-resolver/waterfall/identity';
import {
  type ProviderResult,
  runWaterfall,
  type WaterfallResult,
} from '@/lib/music-resolver/waterfall/runner';

const observedAt = '2026-01-02T03:04:05.000Z';
const youtube = 'https://www.youtube.com/watch?v=AbC_dEf-123';
const soundcloud = 'https://soundcloud.com/ayla/signal-fire';
const bandcamp = 'https://ayla.bandcamp.com/album/signal-fire';
const thumbnail = 'https://assets.example.com/cover.jpg';

const oembed = {
  title: 'Signal Fire',
  author_name: 'Ayla',
  thumbnail_url: thumbnail,
  html: '<iframe src="https://irrelevant.example.com">',
  url: 'https://irrelevant.example.com',
};

function field(
  value: string,
  source: string,
  confidence: number,
  cached = false
) {
  return {
    value,
    provenance: { source, fetchedAt: observedAt, confidence, cached },
  };
}

function expectHealth(
  result: WaterfallResult,
  provider: string,
  status: string
) {
  const health = result.providerStatus.find(
    entry => entry.provider === provider
  );
  expect(health?.status).toBe(status);
  expect(health?.latencyMs).toBeGreaterThanOrEqual(0);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(observedAt);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Live network is prohibited');
    })
  );
});

afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('public URL enrichment', () => {
  it.each([
    [
      'https://youtu.be/AbC_dEf-123?si=tracking',
      youtube,
      'youtube',
      'https://www.youtube.com',
    ],
    [
      'https://music.youtube.com/watch?v=AbC_dEf-123&list=abc',
      youtube,
      'youtube',
      'https://www.youtube.com',
    ],
    [youtube, youtube, 'youtube', 'https://www.youtube.com'],
    [
      `${soundcloud}?si=tracking`,
      soundcloud,
      'soundcloud',
      'https://soundcloud.com',
    ],
  ])(
    'reads oEmbed for %s with provenance on every field',
    async (input, canonical, platform, origin) => {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(oembed));
      const result = await resolveWaterfallUrl(input, { fetcher });
      const provider = `${platform}_oembed`;
      const url = new URL(`${origin}/oembed`);
      url.searchParams.set('url', canonical);
      url.searchParams.set('format', 'json');
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(url.href, {
        signal: expect.any(AbortSignal),
        redirect: 'error',
        credentials: 'omit',
        headers: { Accept: 'application/json' },
      });
      expect(result.fields).toEqual({
        id: field(
          platform === 'youtube' ? 'AbC_dEf-123' : 'ayla/signal-fire',
          'input_url',
          1
        ),
        url: field(canonical, 'input_url', 1),
        kind: field('track', 'input_url', 1),
        platform: field(platform, 'input_url', 1),
        ...(platform === 'soundcloud'
          ? { artistSlug: field('ayla', 'input_url', 1) }
          : {}),
        title: field('Signal Fire', provider, 0.95),
        artist: field('Ayla', provider, 0.95),
        thumbnail: field(thumbnail, provider, 0.95),
      });
      expectHealth(result, 'input_url', 'ok');
      expectHealth(result, provider, 'ok');
      expect(result.degraded).toBe(false);
    }
  );

  it.each([
    ['album', bandcamp, 'MusicAlbum'],
    ['track', 'https://ayla.bandcamp.com/track/signal-fire', 'MusicRecording'],
  ])(
    'reads Bandcamp %s structured metadata before OpenGraph',
    async (kind, canonical, type) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(`
      <head>
        <meta property="og:title" content="Fallback">
        <meta content="${thumbnail}" property="og:image">
        <script type="application/ld+json">malformed{</script>
        <script type="application/ld+json">{
          "@graph":[{"@type":"WebPage"},{"@type":["${type}"],"name":"Signal Fire",
          "byArtist":{"name":"Ayla"},"url":"https://irrelevant.example.com",
          "image":"https://user@assets.example.com/image"}]
        }</script>
      </head>`)
      );
      const result = await resolveWaterfallUrl(`${canonical}?from=embed`, {
        fetcher,
      });
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        canonical,
        expect.objectContaining({
          redirect: 'error',
          credentials: 'omit',
          headers: { Accept: 'text/html' },
        })
      );
      expect(result.fields).toEqual({
        id: field(`ayla/${kind}/signal-fire`, 'input_url', 1),
        url: field(canonical, 'input_url', 1),
        kind: field(kind, 'input_url', 1),
        platform: field('bandcamp', 'input_url', 1),
        artistSlug: field('ayla', 'input_url', 1),
        title: field('Signal Fire', 'bandcamp_public', 0.9),
        artist: field('Ayla', 'bandcamp_public', 0.9),
        thumbnail: field(thumbnail, 'bandcamp_public', 0.9),
      });
      expectHealth(result, 'bandcamp_public', 'ok');
    }
  );

  it('keeps encoded OpenGraph fallback while ignoring comments, scripts, templates and mismatched schema types', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(`
      <head>
        <!-- <meta property="og:title" content="Wrong 1"> -->
        <script>const bait = '<meta property="og:title" content="Wrong 2">';</script>
        <template><meta property="og:title" content="Wrong 3"></template>
        <meta content='Rock &amp; Roll &#8212; Live' property='og:title'>
        <meta property="og:image" content="javascript:alert(1)">
        <script type="application/ld+json">{"@type":"MusicRecording","name":"Different entity"}</script>
      </head>
      <body><meta property="og:image" content="${thumbnail}"></body>`)
    );
    const result = await resolveWaterfallUrl(bandcamp, { fetcher });
    expect(result.fields.title).toEqual(
      field('Rock & Roll — Live', 'bandcamp_public', 0.9)
    );
    expect(result.fields.artist).toBeUndefined();
    expect(result.fields.thumbnail).toBeUndefined();
    expectHealth(result, 'bandcamp_public', 'ok');
  });

  it.each([
    [429, 'rate_limited', true],
    [503, 'upstream_error', true],
    [302, 'upstream_error', true],
    [404, 'not_found', false],
    [410, 'not_found', false],
  ])(
    'preserves identity and does not retry on HTTP %i',
    async (status, health, degraded) => {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status }));
      const result = await resolveWaterfallUrl(youtube, { fetcher });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expectHealth(result, 'youtube_oembed', health);
      expect(result.fields.url).toEqual(field(youtube, 'input_url', 1));
      expect(result.fields.title).toBeUndefined();
      expect(result.degraded).toBe(degraded);
    }
  );

  it.each(['{', 'null', '[1]', '{"title":{}}', ' '.repeat(32 * 1024 + 1)])(
    'classifies invalid oEmbed as upstream_error (fixture %#)',
    async body => {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(body));
      const result = await resolveWaterfallUrl(soundcloud, { fetcher });
      expectHealth(result, 'soundcloud_oembed', 'upstream_error');
      expect(result.fields.id?.value).toBe('ayla/signal-fire');
      expect(result.fields.title).toBeUndefined();
    }
  );

  it('preserves valid oEmbed fields when companion JSON metadata is hostile', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(`{
        "title":"Signal Fire",
        "author_name":["Spoofed"],
        "thumbnail_url":"javascript:alert(1)",
        "__proto__":{"title":"Spoofed"}
      }`)
    );
    const result = await resolveWaterfallUrl(youtube, { fetcher });
    expect(result.fields.title?.value).toBe('Signal Fire');
    expect(result.fields.artist).toBeUndefined();
    expect(result.fields.thumbnail).toBeUndefined();
    expectHealth(result, 'youtube_oembed', 'ok');
  });

  it('aborts a hung transport and preserves URL evidence', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(() => new Promise(() => {}));
    const pending = resolveWaterfallUrl(youtube, {
      fetcher,
      providerTimeoutMs: 25,
    });
    await vi.advanceTimersByTimeAsync(25);
    const result = await pending;
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expectHealth(result, 'youtube_oembed', 'timeout');
    expect(result.fields.url?.value).toBe(youtube);
    expect(result.degraded).toBe(true);
  });

  it('also cancels a body that stalls after the response headers', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
    const pending = resolveWaterfallUrl(bandcamp, {
      fetcher,
      providerTimeoutMs: 25,
    });
    await vi.advanceTimersByTimeAsync(25);
    expectHealth(await pending, 'bandcamp_public', 'timeout');
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('URL-only normalization', () => {
  it.each([
    [
      'http://listen.tidal.com/track/123?u=old',
      'tidal',
      'track',
      '123',
      'https://tidal.com/browse/track/123',
    ],
    [
      'https://tidal.com/browse/artist/42/',
      'tidal',
      'artist',
      '42',
      'https://tidal.com/browse/artist/42',
    ],
    [
      'https://music.amazon.com/albums/b123456789?ref=share',
      'amazon_music',
      'album',
      'B123456789',
      'https://music.amazon.com/albums/B123456789',
    ],
    [
      'https://music.amazon.com/albums/b123456789?trackAsin=b987654321',
      'amazon_music',
      'track',
      'B987654321',
      'https://music.amazon.com/albums/B123456789?trackAsin=B987654321',
    ],
    [
      'https://www.audiomack.com/Ayla/song/signal-fire',
      'audiomack',
      'track',
      'Ayla/song/signal-fire',
      'https://audiomack.com/Ayla/song/signal-fire',
    ],
    [
      'https://www.youtube.com/@AylaMusic',
      'youtube',
      'creator',
      '@aylamusic',
      'https://www.youtube.com/@aylamusic',
    ],
    [
      'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv',
      'youtube',
      'creator',
      'UCabcdefghijklmnopqrstuv',
      'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv',
    ],
    [
      'https://tiktok.com/@Ayla',
      'tiktok',
      'creator',
      'ayla',
      'https://www.tiktok.com/@ayla',
    ],
    [
      'https://instagram.com/Ayla/?igsh=x',
      'instagram',
      'creator',
      'ayla',
      'https://www.instagram.com/ayla',
    ],
    [
      'https://www.twitter.com/Ayla',
      'x',
      'creator',
      'ayla',
      'https://x.com/ayla',
    ],
    [
      'https://twitch.tv/Ayla',
      'twitch',
      'creator',
      'ayla',
      'https://www.twitch.tv/ayla',
    ],
    [
      'https://soundcloud.com/ayla/',
      'soundcloud',
      'creator',
      'ayla',
      'https://soundcloud.com/ayla',
    ],
  ])(
    'emits a stitchable identity without HTTP for %s',
    async (input, platform, kind, id, url) => {
      const fetcher = vi.fn<typeof fetch>();
      expect(canonicalizeWaterfallUrl(input)).toMatchObject({
        platform,
        kind,
        id,
        url,
      });
      const { fields } = await resolveWaterfallUrl(input, { fetcher });
      expect(fields).toMatchObject({
        platform: field(platform, 'input_url', 1),
        id: field(id, 'input_url', 1),
        kind: field(kind, 'input_url', 1),
        url: field(url, 'input_url', 1),
      });
      expect(fetcher).not.toHaveBeenCalled();
    }
  );

  it.each([
    'https://ayla.bandcamp.com.evil.example/track/slug',
    'https://ayla.bandcamp.com:8443/track/slug',
    'https://user@ayla.bandcamp.com/track/slug',
    'https://a.b.bandcamp.com/album/slug',
    'https://ayla.bandcamp.com/track/%2Fslug',
    'https://ayla.bandcamp.com/track/slug//',
    'file:///track/signal-fire',
    'https://soundcloud.com/discover',
    'https://instagram.com/p/abc/',
    'https://x.com/Ayla/status/123',
    'https://tiktok.com/@Ayla/video/123',
    'https://www.youtube.com/watch?v=AbC_dEf-123&v=dQw4w9WgXcQ',
    'https://music.amazon.com/albums/B123456789?trackAsin=not-an-asin',
  ])('rejects unsupported or hostile URL %s without HTTP', async input => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await resolveWaterfallUrl(input, { fetcher })).toEqual({
      fields: {},
      providerStatus: [],
      degraded: false,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('cheapest-first fixture eval', () => {
  it('retains cached provenance, merges the next best evidence and skips the remaining tier', async () => {
    const cached = vi.fn().mockResolvedValue({
      status: 'ok',
      fields: {
        title: field('Signal Fire', 'catalog', 0.96, true),
        artist: field('Guess', 'catalog', 0.4, true),
      },
    } satisfies ProviderResult);
    const free = vi.fn().mockResolvedValue({
      status: 'ok',
      fields: {
        title: field('Different title', 'public', 0.94),
        artist: field('Ayla', 'public', 0.95),
      },
    } satisfies ProviderResult);
    const paid = vi
      .fn()
      .mockResolvedValue({ status: 'not_found' } satisfies ProviderResult);
    const result = await runWaterfall(
      [
        { provider: 'paid', costTier: 2, run: paid },
        { provider: 'public', costTier: 1, run: free },
        { provider: 'cache', costTier: 0, run: cached },
      ],
      { requiredFields: ['title', 'artist'], maxCostTier: 2 }
    );
    expect(result.providerStatus.map(entry => entry.provider)).toEqual([
      'cache',
      'public',
    ]);
    expect(result.fields).toEqual({
      title: field('Signal Fire', 'catalog', 0.96, true),
      artist: field('Ayla', 'public', 0.95),
    });
    expect(cached).toHaveBeenCalledTimes(1);
    expect(free).toHaveBeenCalledTimes(1);
    expect(paid).not.toHaveBeenCalled();
  });

  it('does not let rejected, 429, or 503 tiers block later free evidence', async () => {
    const paid = vi.fn();
    const result = await runWaterfall(
      [
        { provider: 'paid', costTier: 1, run: paid },
        {
          provider: 'transport',
          costTier: 0,
          run: async () => {
            throw new Error('offline');
          },
        },
        {
          provider: 'quota',
          costTier: 0,
          run: async () => ({ status: 'rate_limited' }),
        },
        {
          provider: 'unavailable',
          costTier: 0,
          run: async () => ({ status: 'upstream_error' }),
        },
        {
          provider: 'fallback',
          costTier: 0,
          run: async () => ({
            status: 'ok',
            fields: { title: field('Signal Fire', 'fallback', 0.96) },
          }),
        },
      ],
      { requiredFields: ['title', 'artist'] }
    );
    expect(result.providerStatus.map(({ status }) => status)).toEqual([
      'upstream_error',
      'rate_limited',
      'upstream_error',
      'ok',
    ]);
    expect(result.fields).toEqual({
      title: field('Signal Fire', 'fallback', 0.96),
    });
    expect(result.degraded).toBe(true);
    expect(paid).not.toHaveBeenCalled();
  });
});
