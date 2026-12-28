import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchSafeLink, getLinkSafetyListDate } from './link-safety';

const net = vi.hoisted(() => ({
  lookup: vi.fn(),
  get: vi.fn(),
  feed: vi.fn(),
}));
vi.mock('node:dns/promises', () => ({ lookup: net.lookup }));
vi.mock('node:https', () => ({ get: net.get }));
vi.mock('@/lib/http/bounded-fetch', () => ({ boundedFetch: net.feed }));

function page(statusCode: number, headers: Record<string, string>, body = '') {
  net.get.mockImplementationOnce((_, callback) => {
    callback(
      Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers })
    );
    return { on: vi.fn() };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  net.lookup.mockResolvedValue([{ address: '11.12.13.14' }]);
  net.feed.mockImplementation((_, { consumeResponseBody }) =>
    consumeResponseBody(
      new Response(
        [
          '# Destroylist - Primary Active | hosts | 100 domains | 2026-12-25 20:05 UTC',
          ...Array.from({ length: 100 }, (_, i) => `0.0.0.0 scam${i}.example`),
        ].join('\n')
      )
    )
  );
});

describe('website checks without a live network', () => {
  it.each([
    'http://shop.example',
    'https://127.0.0.1',
    'https://[::1]',
    'https://123.111.222.3',
    'https://a@shop.example',
    'https://shop.example:8080',
    'https://sp0tify.example',
    'https://sроtify.example',
    'https://spotify.com.example',
    'https://go.scam9.example',
    'https://shop.example/update%2Eexe',
    'https://shop.example/a.dmg?x=1',
    'https://shop.example/b.pkg',
    'https://shop.example/c.BAT',
  ])('blocks %s before opening a socket', async url => {
    expect(await fetchSafeLink(url)).toMatchObject({ ok: false });
    expect(net.get).not.toHaveBeenCalled();
  });

  it('checks both redirects, pins the verified IP and reads the final page once', async () => {
    page(302, { location: '/new' });
    page(307, { location: 'https://boutique.example/été' });
    page(200, { 'content-type': 'text/html' }, '<h1>Billets</h1>');
    const beforeRequest = vi.fn().mockResolvedValue(true);
    expect(
      await fetchSafeLink('https://shop.example/', { beforeRequest })
    ).toEqual({
      ok: true,
      status: 200,
      finalUrl: 'https://boutique.example/%C3%A9t%C3%A9',
      html: '<h1>Billets</h1>',
    });
    expect(beforeRequest.mock.calls.map(([url]) => url.hostname)).toEqual([
      'shop.example',
      'shop.example',
      'boutique.example',
    ]);
    expect(net.get).toHaveBeenCalledTimes(3);
    expect(net.get.mock.calls[2][0]).toMatchObject({
      hostname: '11.12.13.14',
      servername: 'boutique.example',
      agent: false,
      headers: {
        Host: 'boutique.example',
        'User-Agent': 'JovieLinkChecker/1.0',
      },
    });
    expect(await getLinkSafetyListDate()).toBe('2026-12-25T20:05:00.000Z');
  });

  it.each(['127.0.0.1', 'fd00::1'])(
    'stops at a mixed private/public answer on a redirect (%s)',
    async address => {
      page(301, { location: 'https://other.example' });
      net.lookup
        .mockResolvedValueOnce([{ address: '11.12.13.14' }])
        .mockResolvedValueOnce([{ address: '11.12.13.14' }, { address }]);
      expect(await fetchSafeLink('https://store.example')).toMatchObject({
        ok: false,
      });
      expect(net.get).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps a link private when DNS stalls, even if a late answer arrives', async () => {
    vi.useFakeTimers();
    try {
      const lookup = Promise.withResolvers<{ address: string }[]>();
      net.lookup.mockReturnValueOnce(lookup.promise);
      const pending = fetchSafeLink('https://pineapple.example');
      await vi.advanceTimersByTimeAsync(12_000);
      expect(await pending).toMatchObject({
        ok: false,
        reason: expect.stringContaining('private'),
      });
      expect(net.lookup).toHaveBeenCalledOnce();
      lookup.resolve([{ address: '11.12.13.14' }]);
      await vi.advanceTimersByTimeAsync(1);
      expect(net.get).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks a large storefront without reading the whole HTML body on save', async () => {
    page(200, { 'content-type': 'text/html' }, 'a'.repeat(600_000));
    expect(
      await fetchSafeLink('https://artist.me', { readBody: false })
    ).toMatchObject({
      ok: true,
      status: 200,
      html: '',
    });
  });

  it('stops at a disallowed hop and blocks a download', async () => {
    page(303, { location: 'https://other.example' });
    const beforeRequest = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    expect(
      await fetchSafeLink('https://store.example', { beforeRequest })
    ).toMatchObject({ ok: false });
    expect(net.get).toHaveBeenCalledTimes(1);
    page(200, { 'content-disposition': 'attachment; filename="photo.exe"' });
    expect(await fetchSafeLink('https://store.example')).toMatchObject({
      ok: false,
    });
  });

  it.each([200, 403, 404, 410, 429])(
    'preserves status %i and robots text',
    async status => {
      page(status, { 'content-type': 'text/plain' }, 'Disallow: /');
      expect(
        await fetchSafeLink('https://store.example/robots.txt')
      ).toMatchObject({
        ok: true,
        status,
        html: 'Disallow: /',
      });
    }
  );

  it('fails closed without a complete list', async () => {
    vi.resetModules();
    net.feed.mockResolvedValue(undefined);
    const fresh = await import('./link-safety');
    expect(await fresh.getLinkSafetyListDate()).toBeNull();
    expect(await fresh.fetchSafeLink('https://store.example')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('private'),
    });
    expect(net.get).not.toHaveBeenCalled();
  });
});
