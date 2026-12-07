import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  issuer: undefined as unknown as OvieOAuthIssuer,
}));
vi.mock('@/lib/ovie/mcp/oauth-server', () => ({
  getDurableOvieOAuthIssuer: () => m.issuer,
}));

import {
  getOvieOAuthIssuer,
  type OvieOAuthIssuer,
  ovieIssuerSecret,
  pkceS256,
} from '@/lib/ovie/mcp/oauth';
import { MemoryOvieOAuthGrantStore } from '@/lib/ovie/mcp/oauth-grant-store';
import { POST } from './route';

describe('POST /api/ovie/oauth/token', () => {
  beforeEach(() => {
    m.issuer = getOvieOAuthIssuer('route-test-secret', {
      grantStore: new MemoryOvieOAuthGrantStore(),
      isCurrentFounder: async () => true,
    });
  });

  it('exchanges refresh_token grant', async () => {
    const issuer = m.issuer;
    const redirectUri = 'https://chatgpt.com/connector/oauth/callback';
    const verifier = 'verifier-abcdefghijklmnopqrstuvwxyz0123456789';
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const code = await issuer.issueCode({
      clientId: client.client_id,
      redirectUri,
      codeChallenge: pkceS256(verifier),
      subject: 'tim',
      isAdmin: true,
    });
    const initial = await issuer.exchangeToken({
      clientId: client.client_id,
      redirectUri,
      code,
      codeVerifier: verifier,
    });

    const prev = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = 'route-test-secret';
    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: client.client_id,
        refresh_token: initial.refresh_token!,
      });
      const res = await POST(
        new Request('https://jov.ie/api/ovie/oauth/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        })
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        access_token: string;
        refresh_token: string;
      };
      expect(json.access_token).toBeTruthy();
      expect(json.refresh_token).not.toBe(initial.refresh_token);
      expect(
        getOvieOAuthIssuer(ovieIssuerSecret()).verifyAccessToken(
          json.access_token
        )?.isAdmin
      ).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = prev;
    }
  });

  it('rejects unsupported grant_type', async () => {
    const res = await POST(
      new Request('https://jov.ie/api/ovie/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credentials' }),
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'unsupported_grant_type' });
  });
});
