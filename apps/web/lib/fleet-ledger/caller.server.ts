import 'server-only';

import { timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';
import type { AccessPolicy } from '@/lib/api/route-pipeline';
import { env } from '@/lib/env-server';

/**
 * Who may write the fleet run ledger (JOV-17527):
 * - GitHub Actions in a JovieInc repository, by OIDC token minted for
 *   FLEET_LEDGER_GITHUB_AUDIENCE (`id-token: write`, no stored secret);
 * - production Summer, by its pinned Vercel OIDC identity (verifier injected
 *   by the operator route, so this module stays outside the operator tree);
 * - hosts without OIDC (lanes, paired Macs), by FLEET_LEDGER_TOKEN when it is
 *   configured. Unset keeps that path closed.
 */
export const GITHUB_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const FLEET_LEDGER_GITHUB_AUDIENCE = 'jovie-fleet-ledger';
export const FLEET_LEDGER_GITHUB_OWNER = 'JovieInc';

let githubKeys: JWTVerifyGetKey | null = null;

function githubJwks(): JWTVerifyGetKey {
  // jose caches keys per instance and bounds each JWKS fetch.
  githubKeys ??= createRemoteJWKSet(
    new URL(`${GITHUB_OIDC_ISSUER}/.well-known/jwks`),
    { timeoutDuration: 5_000, cooldownDuration: 30_000 }
  );
  return githubKeys;
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer ([A-Za-z0-9_.-]{16,8192})$/u.exec(header.trim());
  return match?.[1] ?? null;
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export type FleetLedgerCaller =
  | { readonly kind: 'github'; readonly subject: string }
  | { readonly kind: 'summer' }
  | { readonly kind: 'token' };

export async function verifyGithubActionsToken(
  token: string,
  keys: JWTVerifyGetKey = githubJwks()
): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: GITHUB_OIDC_ISSUER,
      audience: FLEET_LEDGER_GITHUB_AUDIENCE,
      algorithms: ['RS256'],
      clockTolerance: 60,
      requiredClaims: ['exp', 'iat', 'sub'],
    });
    if (payload.repository_owner !== FLEET_LEDGER_GITHUB_OWNER) return null;
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

function looksLikeJwt(token: string): boolean {
  return token.split('.').length === 3;
}

export interface FleetLedgerVerifiers {
  readonly github?: JWTVerifyGetKey;
  readonly summer?: (request: Request) => Promise<boolean>;
}

/** Resolves the caller or null; never trusts request-supplied identity. */
export async function authenticateFleetLedgerCaller(
  request: Request,
  verifiers: FleetLedgerVerifiers = {}
): Promise<FleetLedgerCaller | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const shared = env.FLEET_LEDGER_TOKEN;
  if (shared && sameSecret(token, shared)) return { kind: 'token' };
  if (!looksLikeJwt(token)) return null;
  const subject = await verifyGithubActionsToken(token, verifiers.github);
  if (subject) return { kind: 'github', subject };
  if (verifiers.summer && (await verifiers.summer(request)))
    return { kind: 'summer' };
  return null;
}

/** Route-pipeline access for the ledger ingest route (401 otherwise). */
export function fleetLedgerAccess(
  verifiers: FleetLedgerVerifiers = {}
): AccessPolicy<FleetLedgerCaller> {
  return {
    name: 'fleet-ledger',
    async authorize(request) {
      const caller = await authenticateFleetLedgerCaller(request, verifiers);
      return caller
        ? { ok: true, auth: caller }
        : { ok: false, status: 401, body: { ok: false, code: 'unauthorized' } };
    },
  };
}
