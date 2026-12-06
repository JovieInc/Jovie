import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  acceptedMcpRedirectUris,
  isAllowedMcpRedirectUri,
} from '@/lib/oauth/mcp-redirect-allowlist';
import { authorizeSummerControl } from '@/lib/ovie/control';
import {
  OVIE_MCP_RESOURCE_PATH,
  OVIE_OAUTH_ISSUER_PATH,
  OVIE_OAUTH_SCOPES,
} from './oauth-contract';
import type { OvieOAuthGrantStore } from './oauth-grant-store';

export {
  OVIE_MCP_RESOURCE_PATH,
  OVIE_OAUTH_AUTHORIZATION_SERVER_METADATA_PATH,
  OVIE_OAUTH_DISCOVERY_HEADERS,
  OVIE_OAUTH_ISSUER_PATH,
  OVIE_OAUTH_PROTECTED_RESOURCE_METADATA_PATH,
  OVIE_OAUTH_SCOPES,
} from './oauth-contract';

export const OVIE_FALLBACK_SECRET =
  'jovie-non-production-better-auth-fallback-secret';

/** Access token lifetime for MCP OAuth (refresh extends sessions without re-auth). */
export const OVIE_ACCESS_TOKEN_TTL_SEC = 60 * 60;

/** Refresh token lifetime; each refresh rotates to a new refresh token. */
export const OVIE_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function ovieIssuerSecret(): string {
  return process.env.BETTER_AUTH_SECRET || OVIE_FALLBACK_SECRET;
}

export type OvieOAuthClient = {
  readonly client_id: string;
  readonly redirect_uris: readonly string[];
};

export type OvieIssuedToken = {
  readonly access_token: string;
  readonly token_type: 'Bearer';
  readonly expires_in: number;
  readonly scope: string;
  readonly refresh_token?: string;
  readonly refresh_expires_in?: number;
};

export type OvieAccessClaims = {
  readonly sub: string;
  readonly email?: string;
  readonly isAdmin: boolean;
  readonly scopes: readonly string[];
  readonly exp: number;
};

type ClientClaims = { readonly t: 'c'; readonly u: readonly string[] };
type CodeClaims = {
  readonly t: 'a';
  readonly jti: string;
  readonly c: string;
  readonly r: string;
  readonly ch: string;
  readonly sub: string;
  readonly email?: string;
  readonly admin: boolean;
  readonly scopes: string[];
  readonly exp: number;
};
type RefreshClaims = {
  readonly t: 'r';
  readonly family: string;
  readonly authority: 'user' | 'machine';
  readonly c: string;
  readonly sub: string;
  readonly email?: string;
  readonly admin: boolean;
  readonly scopes: string[];
  readonly exp: number;
  readonly jti: string;
};

export type OvieOAuthIssuerDependencies = {
  readonly grantStore: OvieOAuthGrantStore;
  readonly isCurrentFounder: (subject: string) => Promise<boolean>;
};

export class OvieOAuthIssuer {
  constructor(
    private readonly secret: string,
    private readonly dependencies?: OvieOAuthIssuerDependencies
  ) {}

  metadata(origin: string) {
    const issuer = `${origin}${OVIE_OAUTH_ISSUER_PATH}`;
    return {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      revocation_endpoint: `${issuer}/revoke`,
      // /register is live and allowlist-gated. Advertise it so MCP clients
      // that read this document can register. Better Auth discovery stays
      // behind OVIE_MCP_DYNAMIC_CLIENT_REGISTRATION.
      registration_endpoint: `${issuer}/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...OVIE_OAUTH_SCOPES],
    };
  }

  protectedResourceMetadata(origin: string) {
    return {
      resource: `${origin}${OVIE_MCP_RESOURCE_PATH}`,
      authorization_servers: [`${origin}${OVIE_OAUTH_ISSUER_PATH}`],
      bearer_methods_supported: ['header'],
      scopes_supported: [...OVIE_OAUTH_SCOPES],
    };
  }

  registerClient(input: { redirect_uris?: unknown }): OvieOAuthClient {
    const uris = acceptedMcpRedirectUris(input.redirect_uris);
    return {
      client_id: signPayload(this.secret, {
        t: 'c',
        u: uris,
      } satisfies ClientClaims),
      redirect_uris: uris,
    };
  }

  /** Validate the registered callback before any browser authentication handoff. */
  validateClientRedirect(clientId: string, redirectUri: string): void {
    const client = verifyPayload<ClientClaims>(this.secret, clientId);
    if (
      !client ||
      client.t !== 'c' ||
      !Array.isArray(client.u) ||
      !isAllowedRedirect(redirectUri) ||
      !client.u.includes(redirectUri)
    ) {
      throw new Error('invalid client or redirect_uri');
    }
  }

  async issueCode(input: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    subject: string;
    email?: string;
    isAdmin: boolean;
    scopes?: readonly string[];
  }): Promise<string> {
    this.validateClientRedirect(input.clientId, input.redirectUri);
    const gate = authorizeSummerControl({
      authenticated: true,
      isAdmin: input.isAdmin,
    });
    if (!gate.ok) throw new Error('founder authorization required');
    const expiresAt = Date.now() + 5 * 60 * 1000;
    const code = signPayload(this.secret, {
      t: 'a',
      jti: randomBytes(16).toString('base64url'),
      c: input.clientId,
      r: input.redirectUri,
      ch: input.codeChallenge,
      sub: input.subject,
      email: input.email,
      admin: input.isAdmin,
      scopes: [...(input.scopes ?? OVIE_OAUTH_SCOPES)],
      exp: expiresAt,
    } satisfies CodeClaims);
    const registered = await this.grantStore().registerAuthorizationCode(
      code,
      expiresAt
    );
    if (!registered) throw new Error('authorization code collision');
    return code;
  }

  async exchangeToken(input: {
    clientId: string;
    redirectUri: string;
    code: string;
    codeVerifier: string;
  }): Promise<OvieIssuedToken> {
    const pending = verifyPayload<CodeClaims>(this.secret, input.code);
    if (!isCodeClaims(pending) || pending.exp < Date.now()) {
      throw new Error('invalid code');
    }
    if (pending.c !== input.clientId) throw new Error('invalid client');
    if (pending.r !== input.redirectUri)
      throw new Error('invalid redirect_uri');
    if (pkceS256(input.codeVerifier) !== pending.ch) {
      throw new Error('invalid code_verifier');
    }
    if (!(await this.grantStore().consumeAuthorizationCode(input.code))) {
      throw new Error('invalid code');
    }
    return this.issueTokenPair({
      clientId: input.clientId,
      subject: pending.sub,
      email: pending.email,
      isAdmin: pending.admin,
      scopes: pending.scopes,
      authority: 'user',
    });
  }

  async refreshAccessToken(input: {
    refreshToken: string;
    clientId: string;
  }): Promise<OvieIssuedToken> {
    const pending = verifyPayload<RefreshClaims>(
      this.secret,
      input.refreshToken
    );
    if (!isRefreshClaims(pending) || pending.exp < Date.now()) {
      throw new Error('invalid refresh_token');
    }
    if (pending.c !== input.clientId) throw new Error('invalid client');
    if (!pending.admin) throw new Error('founder authorization required');
    const store = this.grantStore();
    if (
      pending.authority === 'user' &&
      !(await this.currentFounderAuthority(pending.sub))
    ) {
      await store.revokeRefreshFamily(
        pending.family,
        Date.now() + OVIE_REFRESH_TOKEN_TTL_MS
      );
      throw new Error('founder authorization required');
    }
    const nextJti = randomBytes(16).toString('base64url');
    const refreshExp = Date.now() + OVIE_REFRESH_TOKEN_TTL_MS;
    const rotation = await store.rotateRefreshFamily(
      pending.family,
      pending.jti,
      nextJti,
      refreshExp
    );
    if (rotation === 'reused') {
      throw new Error('refresh_token reuse detected');
    }
    if (rotation !== 'rotated') throw new Error('invalid refresh_token');
    return this.createTokenPair({
      clientId: input.clientId,
      subject: pending.sub,
      email: pending.email,
      isAdmin: pending.admin,
      scopes: pending.scopes,
      authority: pending.authority,
      family: pending.family,
      jti: nextJti,
      refreshExp,
    });
  }

  /** Revoke the complete family for any signed member, including a predecessor. */
  async revokeRefreshToken(input: {
    refreshToken: string;
    clientId: string;
  }): Promise<boolean> {
    const pending = verifyPayload<RefreshClaims>(
      this.secret,
      input.refreshToken
    );
    if (!isRefreshClaims(pending) || pending.c !== input.clientId) return false;
    return this.grantStore().revokeRefreshFamily(
      pending.family,
      Date.now() + OVIE_REFRESH_TOKEN_TTL_MS
    );
  }

  /**
   * Founder-only offline mint for cloud agents (BETTER_AUTH_SECRET). No HTTP route.
   */
  async mintFounderRefreshGrant(input: {
    clientId: string;
    subject?: string;
    email?: string;
    scopes?: readonly string[];
  }): Promise<OvieIssuedToken> {
    this.assertRegisteredClient(input.clientId);
    const gate = authorizeSummerControl({
      authenticated: true,
      isAdmin: true,
    });
    if (!gate.ok) throw new Error('founder authorization required');
    return this.issueTokenPair({
      clientId: input.clientId,
      subject: input.subject ?? 'ovie-cloud-agent',
      email: input.email,
      isAdmin: true,
      scopes: [...(input.scopes ?? OVIE_OAUTH_SCOPES)],
      authority: 'machine',
    });
  }

  verifyAccessToken(token: string): OvieAccessClaims | null {
    const claims = verifyPayload<OvieAccessClaims>(this.secret, token);
    if (
      !claims ||
      // Codes and refresh grants carry `admin`. Access tokens carry `isAdmin`.
      typeof claims.isAdmin !== 'boolean' ||
      typeof claims.exp !== 'number' ||
      claims.exp * 1000 < Date.now()
    ) {
      return null;
    }
    return claims;
  }

  private assertRegisteredClient(clientId: string): void {
    const client = verifyPayload<ClientClaims>(this.secret, clientId);
    if (!client || client.t !== 'c' || !Array.isArray(client.u)) {
      throw new Error('invalid client');
    }
  }

  private async issueTokenPair(input: {
    clientId: string;
    subject: string;
    email?: string;
    isAdmin: boolean;
    scopes: readonly string[];
    authority: 'user' | 'machine';
  }): Promise<OvieIssuedToken> {
    const gate = authorizeSummerControl({
      authenticated: true,
      isAdmin: input.isAdmin,
    });
    if (!gate.ok) throw new Error('founder authorization required');
    const refreshExp = Date.now() + OVIE_REFRESH_TOKEN_TTL_MS;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const family = randomBytes(16).toString('base64url');
      const jti = randomBytes(16).toString('base64url');
      if (
        await this.grantStore().registerRefreshFamily(family, jti, refreshExp)
      ) {
        return this.createTokenPair({
          ...input,
          family,
          jti,
          refreshExp,
        });
      }
    }
    throw new Error('refresh family collision');
  }

  private createTokenPair(input: {
    clientId: string;
    subject: string;
    email?: string;
    isAdmin: boolean;
    scopes: readonly string[];
    authority: 'user' | 'machine';
    family: string;
    jti: string;
    refreshExp: number;
  }): OvieIssuedToken {
    const scopes = [...input.scopes];
    const accessExp = Math.floor(Date.now() / 1000) + OVIE_ACCESS_TOKEN_TTL_SEC;
    return {
      access_token: signPayload(this.secret, {
        sub: input.subject,
        email: input.email,
        isAdmin: input.isAdmin,
        scopes,
        exp: accessExp,
      } satisfies OvieAccessClaims),
      token_type: 'Bearer',
      expires_in: OVIE_ACCESS_TOKEN_TTL_SEC,
      scope: scopes.join(' '),
      refresh_token: signPayload(this.secret, {
        t: 'r',
        family: input.family,
        authority: input.authority,
        c: input.clientId,
        sub: input.subject,
        email: input.email,
        admin: input.isAdmin,
        scopes,
        exp: input.refreshExp,
        jti: input.jti,
      } satisfies RefreshClaims),
      refresh_expires_in: Math.floor(OVIE_REFRESH_TOKEN_TTL_MS / 1000),
    };
  }

  private grantStore(): OvieOAuthGrantStore {
    if (!this.dependencies?.grantStore) {
      throw new Error('OAuth grant store is required');
    }
    return this.dependencies.grantStore;
  }

  private async currentFounderAuthority(subject: string): Promise<boolean> {
    if (!this.dependencies?.isCurrentFounder) return false;
    return this.dependencies.isCurrentFounder(subject);
  }
}

function hasStringScopes(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every(scope => typeof scope === 'string')
  );
}

function isCodeClaims(value: CodeClaims | null): value is CodeClaims {
  return Boolean(
    value &&
      value.t === 'a' &&
      typeof value.jti === 'string' &&
      value.jti &&
      typeof value.c === 'string' &&
      typeof value.r === 'string' &&
      typeof value.ch === 'string' &&
      typeof value.sub === 'string' &&
      typeof value.admin === 'boolean' &&
      hasStringScopes(value.scopes) &&
      typeof value.exp === 'number' &&
      Number.isFinite(value.exp)
  );
}

function isRefreshClaims(value: RefreshClaims | null): value is RefreshClaims {
  return Boolean(
    value &&
      value.t === 'r' &&
      typeof value.family === 'string' &&
      value.family &&
      (value.authority === 'user' || value.authority === 'machine') &&
      typeof value.c === 'string' &&
      typeof value.sub === 'string' &&
      typeof value.admin === 'boolean' &&
      hasStringScopes(value.scopes) &&
      typeof value.exp === 'number' &&
      Number.isFinite(value.exp) &&
      typeof value.jti === 'string' &&
      value.jti
  );
}

export function isAllowedRedirect(uri: string): boolean {
  return isAllowedMcpRedirectUri(uri);
}

export function pkceS256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function signPayload(secret: string, payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyPayload<T>(secret: string, token: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret)
    .update(body)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function getOvieOAuthIssuer(
  secret = ovieIssuerSecret(),
  dependencies?: OvieOAuthIssuerDependencies
): OvieOAuthIssuer {
  return new OvieOAuthIssuer(secret, dependencies);
}

export function extractBearer(authorization: string | null): string | null {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice('Bearer '.length).trim();
  return token || null;
}

/**
 * Founder-scoped machine token for the Mac lander. Same HMAC access-token
 * shape as OAuth so /api/ovie/pending and /api/ovie/landed reuse
 * verifyAccessToken. Mint locally with BETTER_AUTH_SECRET — no public mint
 * route and not /api/mcp/{username}.
 */
export function issueOvieLanderAccessToken(input?: {
  readonly subject?: string;
  readonly ttlSec?: number;
  readonly secret?: string;
}): OvieIssuedToken {
  const ttlSec = input?.ttlSec ?? 60 * 60 * 24;
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return {
    access_token: signPayload(input?.secret ?? ovieIssuerSecret(), {
      sub: input?.subject ?? 'ovie-lander',
      isAdmin: true,
      scopes: [...OVIE_OAUTH_SCOPES],
      exp,
    } satisfies OvieAccessClaims),
    token_type: 'Bearer',
    expires_in: ttlSec,
    scope: OVIE_OAUTH_SCOPES.join(' '),
  };
}

/** Entitlements.isAdmin is Clerk-MFA gated; Better Auth has no has() so DB admin is enough. */
export function isOvieOAuthFounder(input: {
  readonly authenticated: boolean;
  readonly entitlementsAdmin: boolean;
  readonly dbAdmin: boolean;
}): boolean {
  return input.authenticated && (input.entitlementsAdmin || input.dbAdmin);
}

/**
 * /identity is Apple-only shared identity (LYB). ChatGPT founder OAuth
 * must use the full Jovie /signin (Google + email). A signed-in
 * non-founder (Hide My Email waitlist) has to reset first or /signin
 * bounces them back to /waitlist.
 */
export function ovieFounderLoginLocation(
  authorizePathAndQuery: string,
  authenticated: boolean
): string {
  const dest = authenticated ? '/api/auth/reset' : '/signin';
  return `${dest}?redirect_url=${encodeURIComponent(authorizePathAndQuery)}`;
}
