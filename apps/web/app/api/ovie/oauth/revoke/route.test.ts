import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getOvieOAuthIssuer,
  type OvieOAuthIssuer,
  pkceS256,
} from '@/lib/ovie/mcp/oauth';
import { MemoryOvieOAuthGrantStore } from '@/lib/ovie/mcp/oauth-grant-store';

const mocks = vi.hoisted(() => ({
  issuer: undefined as unknown as OvieOAuthIssuer,
}));
vi.mock('@/lib/ovie/mcp/oauth-server', () => ({
  getDurableOvieOAuthIssuer: () => mocks.issuer,
}));

import { POST } from './route';

describe('POST /api/ovie/oauth/revoke', () => {
  beforeEach(() => {
    mocks.issuer = getOvieOAuthIssuer('revoke-test-secret', {
      grantStore: new MemoryOvieOAuthGrantStore(),
      isCurrentFounder: async () => true,
    });
  });

  it('revokes the submitted refresh-token family without disclosing state', async () => {
    const redirectUri = 'https://chatgpt.com/connector/oauth/callback';
    const verifier = 'verifier-abcdefghijklmnopqrstuvwxyz0123456789';
    const client = mocks.issuer.registerClient({
      redirect_uris: [redirectUri],
    });
    const code = await mocks.issuer.issueCode({
      clientId: client.client_id,
      redirectUri,
      codeChallenge: pkceS256(verifier),
      subject: 'founder',
      isAdmin: true,
    });
    const token = await mocks.issuer.exchangeToken({
      clientId: client.client_id,
      redirectUri,
      code,
      codeVerifier: verifier,
    });
    const body = new URLSearchParams({
      token: token.refresh_token!,
      client_id: client.client_id,
    });
    const response = await POST(
      new NextRequest('https://jov.ie/api/ovie/oauth/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    await expect(
      mocks.issuer.refreshAccessToken({
        refreshToken: token.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('returns the same success response for an unknown token', async () => {
    const response = await POST(
      new NextRequest('https://jov.ie/api/ovie/oauth/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'unknown', client_id: 'unknown' }),
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
  });

  it.each(['null', '{"token":42,"client_id":"xyz"}'])(
    'returns a client error for an invalid JSON request',
    async body => {
      const response = await POST(
        new NextRequest('https://jov.ie/api/ovie/oauth/revoke', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: 'invalid_request',
      });
    }
  );
});
