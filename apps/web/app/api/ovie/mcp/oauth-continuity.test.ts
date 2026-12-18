import { afterEach, expect, it, vi } from 'vitest';
import type { OvieOAuthIssuer } from '@/lib/ovie/mcp/oauth';

const mocks = vi.hoisted(() => ({
  issuer: undefined as unknown as OvieOAuthIssuer,
}));

vi.mock('@/lib/admin/roles', () => ({ isAdmin: vi.fn() }));
vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  getOvieOperatorEntitlements: vi.fn(),
}));
vi.mock('@/lib/ovie/mcp/runtime-store', () => ({
  getOvieOperatingStore: () => ({}),
}));
vi.mock('@/lib/ovie/mcp/oauth-server', () => ({
  getDurableOvieOAuthIssuer: () => mocks.issuer,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('renews a read-only MCP grant after access expiry and issuer restart', async () => {
  vi.stubEnv('BETTER_AUTH_SECRET', 'synthetic-ovie-continuity-test');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

  const origin = 'https://ovie.test';
  const redirectUri = 'https://chatgpt.com/connector/oauth/callback';
  const verifier = 'synthetic-pkce-verifier-for-ovie-continuity';
  const subject = 'synthetic-ovie-reader';
  const { getOvieOAuthIssuer, pkceS256 } = await import('@/lib/ovie/mcp/oauth');
  const { MemoryOvieOAuthGrantStore } = await import(
    '@/lib/ovie/mcp/oauth-grant-store'
  );
  const { POST: exchange } = await import('../oauth/token/route');
  const { POST: read } = await import('./route');
  const issuer = getOvieOAuthIssuer(undefined, {
    grantStore: new MemoryOvieOAuthGrantStore(),
    isCurrentFounder: async () => true,
  });
  mocks.issuer = issuer;
  const { client_id: clientId } = issuer.registerClient({
    redirect_uris: [redirectUri],
  });
  const code = await issuer.issueCode({
    clientId,
    redirectUri,
    codeChallenge: pkceS256(verifier),
    subject,
    isAdmin: true,
    scopes: ['ovie:read'],
  });

  const tokenRequest = (params: Record<string, string>) =>
    new Request(`${origin}/api/ovie/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: clientId, ...params }),
    });
  const readRequest = (token: string) =>
    new Request(`${origin}/api/ovie/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_invariant_stewardship' },
      }),
    });

  const issued = await exchange(
    tokenRequest({
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    })
  );
  expect(issued.status).toBe(200);
  const initial = await issued.json();
  const beforeExpiry = await read(readRequest(initial.access_token));
  expect(beforeExpiry.status).toBe(200);
  const receipt = await beforeExpiry.json();
  expect(receipt).toMatchObject({
    result: { structuredContent: { schemaVersion: expect.anything() } },
  });

  vi.setSystemTime(Date.now() + (initial.expires_in + 1) * 1000);
  expect((await read(readRequest(initial.access_token))).status).toBe(401);
  expect((await read(readRequest(initial.refresh_token))).status).toBe(401);

  // Reload the issuer and HTTP entry points in a fresh module registry.
  vi.resetModules();
  const { POST: refresh } = await import('../oauth/token/route');
  const { POST: readAfterRestart } = await import('./route');
  const { resolveOviePrincipal } = await import('@/lib/ovie/mcp/principal');

  const renewed = await refresh(
    tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: initial.refresh_token,
    })
  );
  expect(renewed.status).toBe(200);
  const next = await renewed.json();
  expect(next.refresh_token).toEqual(expect.any(String));
  expect(next.refresh_token).not.toBe(initial.refresh_token);
  await expect(
    resolveOviePrincipal(readRequest(next.access_token))
  ).resolves.toMatchObject({
    authenticated: true,
    subject,
    scopes: ['ovie:read'],
  });

  const afterRestart = await readAfterRestart(readRequest(next.access_token));
  expect(afterRestart.status).toBe(200);
  expect(await afterRestart.json()).toEqual(receipt);
});
