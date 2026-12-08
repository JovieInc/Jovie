import { MemoryLedgerStore } from '@jovie/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveContractClients } from '../../e2e/helpers/live-contract';
import {
  fixtureFetch,
  startProviderServer,
} from '../../fixtures/provider-server.mjs';

vi.mock('@sentry/nextjs', () => ({
  startSpan: async (
    _options: unknown,
    callback: (span: {
      setAttribute: ReturnType<typeof vi.fn>;
      setStatus: ReturnType<typeof vi.fn>;
    }) => unknown
  ) => callback({ setAttribute: vi.fn(), setStatus: vi.fn() }),
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  getClient: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const credentials = {
  spotifyId: 'fixture-id',
  spotifySecret: 'fixture-secret',
  musicfetchToken: 'fixture-token',
};
const at = Date.parse('2026-12-07T12:00:00Z');

describe('live provider caps without live network', () => {
  it('fails closed before transport when credentials are missing', () => {
    const fetchImpl = vi.fn();
    expect(() =>
      liveContractClients({ ...credentials, musicfetchToken: '', fetchImpl })
    ).toThrow('requires');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('counts attempts, refuses retries, and shares the daily cap across runs', async () => {
    const store = new MemoryLedgerStore();
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ ok: true })
    );
    const options = { ...credentials, store, fetchImpl, now: () => at };
    const first = liveContractClients(options);
    expect((await first.musicfetchLookup()).status).toBe(200);
    const second = liveContractClients(options);
    await expect(second.musicfetchLookup()).rejects.toThrow('shed');
    expect(first.calls.musicfetch).toBe(1);
    expect(second.calls.musicfetch).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });

  it('enforces the per-run cap even after the daily budget resets', async () => {
    let now = at;
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({}));
    const clients = liveContractClients({
      ...credentials,
      store: new MemoryLedgerStore(),
      fetchImpl,
      now: () => now,
    });
    await clients.musicfetchLookup();
    now += 86_400_000;
    await expect(clients.musicfetchLookup()).rejects.toThrow('exhausted');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('makes only token + search calls and never retries a provider failure', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) =>
      init?.method === 'POST'
        ? Response.json({ access_token: 'fixture-access' })
        : Response.json({ error: 'unavailable' }, { status: 503 })
    );
    const clients = liveContractClients({
      ...credentials,
      store: new MemoryLedgerStore(),
      fetchImpl,
      now: () => at,
    });
    await expect(clients.spotifySearch()).rejects.toThrow();
    expect(clients.calls).toEqual({ spotify: 2, musicfetch: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('golden-path loopback provider transport', () => {
  it('serves both fixture catalogs and MusicFetch through a local server; rejects unrecorded inputs', async () => {
    const { server, origin } = await startProviderServer();
    const nativeFetch = globalThis.fetch;
    const transport = vi.fn(nativeFetch);
    vi.stubGlobal('fetch', fixtureFetch(origin, transport));
    try {
      vi.stubEnv('SPOTIFY_CLIENT_ID', '0'.repeat(32));
      vi.stubEnv('SPOTIFY_CLIENT_SECRET', '0'.repeat(32));
      const spotify = await import('@/lib/spotify');
      const artist = await spotify.getSpotifyArtist('1ZlSI1juLMMN1HU8X7RViN');
      expect(artist).toMatchObject({
        id: '1ZlSI1juLMMN1HU8X7RViN',
        name: 'UNMARKED',
      });
      const imported = await spotify.getSpotifyArtistAlbums(
        '1ZlSI1juLMMN1HU8X7RViN'
      );
      expect(imported.complete).toBe(true);
      expect(imported.albums).toHaveLength(1);
      const image = await fetch('https://i.scdn.co/image/golden-path-fixture');
      expect(image.headers.get('content-type')).toBe('image/png');
      expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(1000);
      const token = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { authorization: 'fixture-only' },
      });
      expect((await token.json()).access_token).toBe('fixture-token');
      for (const id of ['1ZlSI1juLMMN1HU8X7RViN', '6TWG4bY1qzp0lJuxxFtl6F']) {
        const albums = await (
          await fetch(`https://api.spotify.com/v1/artists/${id}/albums`)
        ).json();
        expect(albums.items[0].id).toMatch(/^[A-Za-z0-9]{22}$/);
        const full = await (
          await fetch(
            `https://api.spotify.com/v1/albums?ids=${albums.items[0].id}`
          )
        ).json();
        expect(full.albums[0].artists[0].id).toBe(id);
        expect(full.albums[0].tracks.items[0].id).toMatch(/^[A-Za-z0-9]{22}$/);
        expect(full.albums[0].tracks.items[0].external_ids.isrc).toBe(
          id === '1ZlSI1juLMMN1HU8X7RViN' ? 'USAAA2600001' : 'USAAA2600002'
        );
        const params = new URLSearchParams({
          url: `https://open.spotify.com/artist/${id}`,
        });
        const data = await (
          await fetch(`https://api.musicfetch.io/url?${params}`)
        ).json();
        expect(data.result.services.spotify.id).toBe(id);
        expect(data.result.services.appleMusic.link).toContain('/artist/');
      }
      expect((await fetch('https://api.spotify.com/v1/me')).status).toBe(501);
      expect(
        (await fetch('https://api.musicfetch.io/url?url=https://example.test'))
          .status
      ).toBe(501);
      expect(
        transport.mock.calls.every(([url]) => String(url).startsWith(origin))
      ).toBe(true);
      expect(transport.mock.calls.every(([, init]) => !init?.headers)).toBe(
        true
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
