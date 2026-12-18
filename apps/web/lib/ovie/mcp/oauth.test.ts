import { afterEach, describe, expect, it } from 'vitest';
import { MCP_REDIRECT_CLIENT_FAMILIES } from '@/lib/oauth/mcp-redirect-allowlist';
import {
  getOvieOAuthIssuer,
  isAllowedRedirect,
  OVIE_ACCESS_TOKEN_TTL_SEC,
  OVIE_OAUTH_SCOPES,
  pkceS256,
  signPayload,
} from './oauth';
import { MemoryOvieOAuthGrantStore } from './oauth-grant-store';

function statefulIssuer(
  secret: string,
  options?: {
    grantStore?: MemoryOvieOAuthGrantStore;
    isCurrentFounder?: (subject: string) => Promise<boolean>;
  }
) {
  return getOvieOAuthIssuer(secret, {
    grantStore: options?.grantStore ?? new MemoryOvieOAuthGrantStore(),
    isCurrentFounder: options?.isCurrentFounder ?? (async () => true),
  });
}

const REDIRECTS = [
  'https://chatgpt.com/connector/oauth/callback',
  'https://claude.ai/api/mcp/auth_callback',
  'https://www.cursor.com/agents/mcp/oauth/callback',
  'cursor://anysphere.cursor-mcp/oauth/callback',
  'https://vscode.dev/redirect',
  'http://127.0.0.1:33418/',
  'http://[::1]:3118/callback',
] as const;

describe('Ovie OAuth dynamic client registration', () => {
  it('keeps ChatGPT, Claude, Cursor, VS Code, and loopback callbacks', () => {
    const client = getOvieOAuthIssuer('test-secret').registerClient({
      redirect_uris: [...REDIRECTS],
    });
    expect(client.redirect_uris).toEqual([...REDIRECTS]);
    expect(isAllowedRedirect(REDIRECTS[0])).toBe(true);
  });

  it('names the rejected redirect instead of dropping it', () => {
    expect(() =>
      getOvieOAuthIssuer('test-secret').registerClient({
        redirect_uris: [
          'https://chatgpt.com/callback',
          'https://evilcursor.com/cb',
        ],
      })
    ).toThrow(
      `redirect_uri "https://evilcursor.com/cb" is not allowed. Allowed clients: ${MCP_REDIRECT_CLIENT_FAMILIES}.`
    );
  });
});

describe('Ovie OAuth discovery advertisement', () => {
  const origin = 'https://jov.ie';

  afterEach(() => {
    delete process.env.FEATURE_OVIE_MCP_DYNAMIC_CLIENT_REGISTRATION;
  });

  it('advertises registration_endpoint from the issuer origin while the Better Auth flag is off', () => {
    const metadata = getOvieOAuthIssuer('test-secret').metadata(origin);
    expect(metadata.registration_endpoint).toBe(
      `${origin}/api/ovie/oauth/register`
    );
    expect(metadata.authorization_endpoint).toBe(
      `${origin}/api/ovie/oauth/authorize`
    );
    expect(metadata.token_endpoint).toBe(`${origin}/api/ovie/oauth/token`);
    expect(metadata.revocation_endpoint).toBe(
      `${origin}/api/ovie/oauth/revoke`
    );
  });

  it('keeps the same registration_endpoint when the Better Auth flag is on', () => {
    process.env.FEATURE_OVIE_MCP_DYNAMIC_CLIENT_REGISTRATION = 'true';
    const metadata = getOvieOAuthIssuer('test-secret').metadata(origin);
    expect(metadata.registration_endpoint).toBe(
      `${origin}/api/ovie/oauth/register`
    );
  });

  it('advertises refresh_token grant type', () => {
    const metadata = getOvieOAuthIssuer('test-secret').metadata(origin);
    expect(metadata.grant_types_supported).toContain('refresh_token');
  });
});

describe('Ovie OAuth refresh tokens', () => {
  const secret = 'refresh-test-secret';
  const redirectUri = 'https://www.cursor.com/agents/mcp/oauth/callback';
  const verifier = 'verifier-abcdefghijklmnopqrstuvwxyz0123456789';

  async function founderCodeExchange(issuer = statefulIssuer(secret)) {
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const code = await issuer.issueCode({
      clientId: client.client_id,
      redirectUri,
      codeChallenge: pkceS256(verifier),
      subject: 'tim',
      email: 'tim@meetjovie.com',
      isAdmin: true,
    });
    const token = await issuer.exchangeToken({
      clientId: client.client_id,
      redirectUri,
      code,
      codeVerifier: verifier,
    });
    return { issuer, client, code, token };
  }

  it('returns refresh_token on authorization_code exchange with 1h access TTL', async () => {
    const { token } = await founderCodeExchange();
    expect(token.refresh_token).toBeTruthy();
    expect(token.expires_in).toBe(OVIE_ACCESS_TOKEN_TTL_SEC);
    expect(token.refresh_expires_in).toBe(30 * 24 * 60 * 60);
  });

  it('atomically permits one concurrent authorization-code exchange', async () => {
    const issuer = statefulIssuer(secret);
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const code = await issuer.issueCode({
      clientId: client.client_id,
      redirectUri,
      codeChallenge: pkceS256(verifier),
      subject: 'tim',
      isAdmin: true,
    });
    const exchange = () =>
      issuer.exchangeToken({
        clientId: client.client_id,
        redirectUri,
        code,
        codeVerifier: verifier,
      });
    const attempts = await Promise.allSettled([exchange(), exchange()]);
    expect(
      attempts.filter(result => result.status === 'fulfilled')
    ).toHaveLength(1);
    expect(
      attempts.filter(result => result.status === 'rejected')
    ).toHaveLength(1);
  });

  it('rotates refresh_token and preserves founder scopes', async () => {
    const { issuer, client, token: initial } = await founderCodeExchange();
    const rotated = await issuer.refreshAccessToken({
      refreshToken: initial.refresh_token!,
      clientId: client.client_id,
    });
    expect(rotated.refresh_token).not.toBe(initial.refresh_token);
    const claims = issuer.verifyAccessToken(rotated.access_token);
    expect(claims?.isAdmin).toBe(true);
    expect(claims?.email).toBe('tim@meetjovie.com');
  });

  it('revokes the family when a predecessor refresh token is reused', async () => {
    const { issuer, client, token: initial } = await founderCodeExchange();
    const rotated = await issuer.refreshAccessToken({
      refreshToken: initial.refresh_token!,
      clientId: client.client_id,
    });
    await expect(
      issuer.refreshAccessToken({
        refreshToken: initial.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/reuse/);
    await expect(
      issuer.refreshAccessToken({
        refreshToken: rotated.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('revokes concurrent refresh rotation after accepting exactly one', async () => {
    const { issuer, client, token: initial } = await founderCodeExchange();
    const rotate = () =>
      issuer.refreshAccessToken({
        refreshToken: initial.refresh_token!,
        clientId: client.client_id,
      });
    const attempts = await Promise.allSettled([rotate(), rotate()]);
    const tokens = attempts.flatMap(result =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    expect(tokens).toHaveLength(1);
    expect(
      attempts.filter(result => result.status === 'rejected')
    ).toHaveLength(1);
    await expect(
      issuer.refreshAccessToken({
        refreshToken: tokens[0].refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('revalidates current founder authority and revokes removed admins', async () => {
    let isFounder = true;
    const issuer = statefulIssuer(secret, {
      isCurrentFounder: async () => isFounder,
    });
    const { client, token } = await founderCodeExchange(issuer);
    isFounder = false;
    await expect(
      issuer.refreshAccessToken({
        refreshToken: token.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/founder authorization required/);
    isFounder = true;
    await expect(
      issuer.refreshAccessToken({
        refreshToken: token.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('explicitly revokes a refresh-token family', async () => {
    const { issuer, client, token } = await founderCodeExchange();
    await expect(
      issuer.revokeRefreshToken({
        refreshToken: token.refresh_token!,
        clientId: client.client_id,
      })
    ).resolves.toBe(true);
    await expect(
      issuer.refreshAccessToken({
        refreshToken: token.refresh_token!,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('rejects expired refresh tokens', async () => {
    const issuer = statefulIssuer(secret);
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const stale = signPayload(secret, {
      t: 'r',
      family: 'expired-family',
      authority: 'user',
      c: client.client_id,
      sub: 'tim',
      admin: true,
      scopes: ['ovie:read', 'ovie:write'],
      exp: Date.now() - 1,
      jti: 'stale',
    });
    await expect(
      issuer.refreshAccessToken({
        refreshToken: stale,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/invalid refresh_token/);
  });

  it('rejects non-admin refresh claims', async () => {
    const issuer = statefulIssuer(secret);
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const refresh = signPayload(secret, {
      t: 'r',
      family: 'non-founder-family',
      authority: 'user',
      c: client.client_id,
      sub: 'fan',
      admin: false,
      scopes: ['ovie:read'],
      exp: Date.now() + 60_000,
      jti: 'non-founder',
    });
    await expect(
      issuer.refreshAccessToken({
        refreshToken: refresh,
        clientId: client.client_id,
      })
    ).rejects.toThrow(/founder/);
  });

  it('rejects refresh_token for the wrong client_id', async () => {
    const { issuer, token } = await founderCodeExchange();
    const other = issuer.registerClient({
      redirect_uris: ['http://127.0.0.1:33418/'],
    });
    await expect(
      issuer.refreshAccessToken({
        refreshToken: token.refresh_token!,
        clientId: other.client_id,
      })
    ).rejects.toThrow(/invalid client/);
  });

  it('keeps secret-minted grants intentionally machine-scoped', async () => {
    const issuer = statefulIssuer(secret, {
      isCurrentFounder: async () => false,
    });
    const client = issuer.registerClient({ redirect_uris: [redirectUri] });
    const minted = await issuer.mintFounderRefreshGrant({
      clientId: client.client_id,
      subject: 'ovie-cloud-agent',
    });
    expect(minted.refresh_token).toBeTruthy();
    expect(issuer.verifyAccessToken(minted.access_token)?.isAdmin).toBe(true);
    await expect(
      issuer.refreshAccessToken({
        refreshToken: minted.refresh_token!,
        clientId: client.client_id,
      })
    ).resolves.toMatchObject({ token_type: 'Bearer' });
  });
});

describe('Ovie OAuth authorization-code contracts', () => {
  it('registers ChatGPT redirects and completes PKCE across instances', async () => {
    const grantStore = new MemoryOvieOAuthGrantStore();
    const dependencies = {
      grantStore,
      isCurrentFounder: async () => true,
    };
    const registrar = getOvieOAuthIssuer('test-secret', dependencies);
    const exchanger = getOvieOAuthIssuer('test-secret', dependencies);
    const verifier = 'verifier-abcdefghijklmnopqrstuvwxyz0123456789';
    const redirectUri = 'https://chatgpt.com/connector/oauth/callback';
    const client = registrar.registerClient({ redirect_uris: [redirectUri] });
    const code = await registrar.issueCode({
      clientId: client.client_id,
      redirectUri,
      codeChallenge: pkceS256(verifier),
      subject: 'tim',
      email: 'tim@meetjovie.com',
      isAdmin: true,
    });
    const token = await exchanger.exchangeToken({
      clientId: client.client_id,
      redirectUri,
      code,
      codeVerifier: verifier,
    });
    const claims = exchanger.verifyAccessToken(token.access_token);
    expect(claims?.isAdmin).toBe(true);
    expect(claims?.email).toBe('tim@meetjovie.com');
    expect(claims?.scopes).toEqual([...OVIE_OAUTH_SCOPES]);
    expect(token.scope).toBe(OVIE_OAUTH_SCOPES.join(' '));
    expect(isAllowedRedirect('https://evil.example/cb')).toBe(false);
  });

  it('refuses non-founder authorization codes', async () => {
    const issuer = getOvieOAuthIssuer('test-secret-2', {
      grantStore: new MemoryOvieOAuthGrantStore(),
      isCurrentFounder: async () => false,
    });
    const client = issuer.registerClient({
      redirect_uris: ['http://localhost:3210/cb'],
    });
    await expect(
      issuer.issueCode({
        clientId: client.client_id,
        redirectUri: 'http://localhost:3210/cb',
        codeChallenge: 'abc',
        subject: 'fan',
        isAdmin: false,
      })
    ).rejects.toThrow(/founder/);
  });
});
