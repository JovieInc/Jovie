// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { loadFreshGoogleAccessToken } from '@/lib/connectors/google-calendar/access-token';
import { type Emulators, startEmulators } from '@/tests/emulate/kit';
import { GET as authorizeYoutube } from '../youtube/authorize/route';
import { GET as callbackYoutube } from '../youtube/callback/route';
import { GET as authorizeGoogle } from './authorize/route';
import { GET as callbackGoogle } from './callback/route';

const appUrl = 'http://localhost:3000';
let kit: Emulators;
const { store, load } = vi.hoisted(() => ({ store: vi.fn(), load: vi.fn() }));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'local-user' }),
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: async () => ({ ok: true }),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/env-server', () => ({
  env: {
    GOOGLE_OAUTH_CLIENT_ID: 'local-client',
    GOOGLE_OAUTH_CLIENT_SECRET: 'local-secret',
  },
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [{ id: 'local-user' }] }),
      }),
    }),
    insert: () => ({
      values: ({ provider }: { provider: string }) => ({
        onConflictDoUpdate: () => ({
          returning: async () => [{ id: provider }],
        }),
      }),
    }),
  },
}));
vi.mock('@/lib/connectors/token-vault', () => ({
  loadDecryptedToken: load,
  storeTokens: store,
  withRefreshLock: (_id: string, run: () => Promise<unknown>) => run(),
}));
// emulate 0.15 has Google OAuth but no YouTube Data API.
vi.mock('@/lib/connectors/youtube/provider', () => ({
  listOwnedYouTubeChannels: async () => [
    { id: 'channel', title: 'Local artist' },
  ],
}));
vi.mock('@/lib/http/server-fetch', () => ({
  serverFetch: (url: string, init: RequestInit) => {
    const path = new Map([
      ['https://oauth2.googleapis.com/token', '/oauth2/token'],
      ['https://www.googleapis.com/oauth2/v3/userinfo', '/oauth2/v2/userinfo'],
    ]).get(url);
    if (!path) throw new Error('Unexpected connector endpoint');
    return fetch(kit.url('google') + path, { ...init, redirect: 'error' });
  },
}));
beforeAll(async () => {
  kit = await startEmulators({ services: ['google'], appUrl });
});
afterAll(async () => {
  await kit?.close();
});

for (const [provider, authorize, callback] of [
  ['google', authorizeGoogle, callbackGoogle],
  ['youtube', authorizeYoutube, callbackYoutube],
] as const) {
  it(`${provider} authorizes, stores refreshable grants and rejects revoked tokens`, async () => {
    store.mockClear();
    const base = kit.url('google');
    const route = appUrl + '/api/connectors/' + provider;
    const start = await authorize(
      new Request(
        route +
          '/authorize?creatorProfileId=11111111-1111-4111-8111-111111111111'
      )
    );
    const consent = new URL(String(start.headers.get('location')));
    expect(consent.origin + consent.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth'
    );
    const params = consent.searchParams;
    expect(Object.fromEntries(params)).toMatchObject({
      access_type: 'offline',
      prompt: 'consent',
      response_type: 'code',
      redirect_uri: route + '/callback',
    });
    const picker = await fetch(base + consent.pathname + consent.search, {
      redirect: 'error',
    });
    expect(picker.ok).toBe(true);
    const email = (await picker.text()).match(
      /name="email" value="([^"]+)"/
    )?.[1];
    if (!email) throw new Error('No Google identity');
    params.set('email', email);
    const allowed = await fetch(base + consent.pathname + '/callback', {
      method: 'POST',
      body: params,
      redirect: 'manual',
    });
    expect(allowed.status).toBe(302);
    const result = await callback(
      new Request(String(allowed.headers.get('location')))
    );
    expect(result.headers.get('location')).toContain('connected=' + provider);
    expect(store).toHaveBeenCalledTimes(provider === 'google' ? 2 : 1);
    const grants = store.mock.calls.slice();
    for (const [grant] of grants) {
      expect(grant.refreshToken).toBeTruthy();
      expect(grant.refreshToken).not.toBe(grant.accessToken);
    }
    const grant = grants[0][0];
    load.mockResolvedValue({ ...grant, expiresAt: new Date(0) });
    const next = await loadFreshGoogleAccessToken(grant.connectorAccountId);
    expect(next).toBeTruthy();
    expect(next).not.toBe(grant.accessToken);
    expect(store).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accessToken: next,
        refreshToken: grant.refreshToken,
      })
    );
    const revoked = await fetch(base + '/oauth2/revoke', {
      method: 'POST',
      body: new URLSearchParams({ token: grant.refreshToken }),
      redirect: 'error',
    });
    expect(revoked.ok).toBe(true);
    store.mockClear();
    expect(
      await loadFreshGoogleAccessToken(grant.connectorAccountId)
    ).toBeNull();
    expect(store).not.toHaveBeenCalled();
  });
}
