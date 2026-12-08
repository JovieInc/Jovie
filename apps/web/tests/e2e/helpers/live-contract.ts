import { createApiClient } from '../../../../../packages/api-client/client.ts';
import {
  FileLedgerStore,
  hashCredential,
  type LedgerStore,
} from '../../../../../packages/api-client/store.ts';

export const LIVE_CALL_CAPS = { spotify: 2, musicfetch: 1 } as const;
export const LIVE_ARTIST = '6M2wZ9GZgrQXHCFfjv46we'; // dualipa: the only live handle.

export function liveContractClients({
  spotifyId,
  spotifySecret,
  musicfetchToken,
  fetchImpl = globalThis.fetch,
  store = new FileLedgerStore(),
  now = Date.now,
}: {
  spotifyId: string;
  spotifySecret: string;
  musicfetchToken: string;
  fetchImpl?: typeof fetch;
  store?: LedgerStore;
  now?: () => number;
}) {
  if (!spotifyId || !spotifySecret || !musicfetchToken)
    throw new Error(
      'Live contract requires Spotify and MusicFetch credentials'
    );
  const calls = { spotify: 0, musicfetch: 0 };
  const clients = Object.fromEntries(
    (['spotify', 'musicfetch'] as const).map(provider => [
      provider,
      createApiClient({
        provider,
        credential: hashCredential(
          provider,
          provider === 'spotify' ? spotifyId : musicfetchToken
        ),
        store,
        now,
        hooks: {
          merge(state, _prepared, at) {
            const resetAt = (Math.floor(at / 86_400_000) + 1) * 86_400_000;
            if (state.buckets.liveContractDay?.resetAt !== resetAt)
              state.buckets.liveContractDay = {
                limit: null,
                remaining: LIVE_CALL_CAPS[provider],
                resetAt,
                observedAt: at,
              };
          },
        },
        fetch: async (input, init) => {
          const url = new URL(String(input));
          const allowed =
            provider === 'spotify'
              ? (url.origin === 'https://accounts.spotify.com' &&
                  url.pathname === '/api/token' &&
                  init?.method === 'POST') ||
                (url.origin === 'https://api.spotify.com' &&
                  url.pathname === '/v1/search' &&
                  url.searchParams.get('q') === 'Dua Lipa' &&
                  url.searchParams.get('limit') === '1' &&
                  url.searchParams.get('type') === 'artist' &&
                  init?.method === 'GET')
              : url.origin === 'https://api.musicfetch.io' &&
                url.pathname === '/url' &&
                url.searchParams.get('url') ===
                  `https://open.spotify.com/artist/${LIVE_ARTIST}` &&
                init?.method === 'GET';
          if (!allowed)
            throw new Error(
              'Live contract refused an unexpected provider request'
            );
          if (calls[provider] >= LIVE_CALL_CAPS[provider])
            throw new Error(
              `Live contract ${provider} per-run call cap exceeded`
            );
          calls[provider] += 1; // Charge attempts, including timeouts and failed responses.
          return fetchImpl(input, { ...init, redirect: 'error' });
        },
      }),
    ])
  ) as Record<'spotify' | 'musicfetch', ReturnType<typeof createApiClient>>;
  const request = (
    provider: 'spotify' | 'musicfetch',
    options: Parameters<typeof clients.spotify.request>[0]
  ) =>
    clients[provider].request({
      ...options,
      priority: 'report',
      costs: { liveContractDay: 1 },
      maxAttempts: 1,
      maxWaitMs: 0,
      timeoutMs: 15_000,
      conditional: false,
      coalesce: false,
    });
  return {
    calls,
    async spotifySearch() {
      const token = await request('spotify', {
        url: 'https://accounts.spotify.com/api/token',
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${spotifyId}:${spotifySecret}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (token.status !== 200)
        throw new Error(`Spotify token status ${token.status}`);
      const body = token.json<{ access_token: string }>();
      if (!body.access_token)
        throw new Error('Spotify token response missing access_token');
      return request('spotify', {
        url: 'https://api.spotify.com/v1/search?q=Dua+Lipa&type=artist&limit=1',
        headers: { authorization: `Bearer ${body.access_token}` },
      });
    },
    musicfetchLookup() {
      const params = new URLSearchParams({
        url: `https://open.spotify.com/artist/${LIVE_ARTIST}`,
        services: 'spotify,appleMusic,deezer',
      });
      return request('musicfetch', {
        url: `https://api.musicfetch.io/url?${params}`,
        headers: { 'x-token': musicfetchToken },
      });
    },
  };
}
