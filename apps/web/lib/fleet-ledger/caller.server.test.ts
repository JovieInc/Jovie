import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/env-server', () => ({
  env: { FLEET_LEDGER_TOKEN: 'fleet-ledger-shared-token-0123456789abcdef' },
}));

const {
  authenticateFleetLedgerCaller,
  fleetLedgerAccess,
  FLEET_LEDGER_GITHUB_AUDIENCE,
  GITHUB_OIDC_ISSUER,
} = await import('./caller.server');

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
const github = createLocalJWKSet({ keys: [jwk] });

function sign(
  claims: Record<string, unknown>,
  audience = FLEET_LEDGER_GITHUB_AUDIENCE
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(GITHUB_OIDC_ISSUER)
    .setAudience(audience)
    .setSubject('repo:JovieInc/Jovie:ref:refs/heads/main')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

const req = (token: string) =>
  new Request('https://jov.ie/api/internal/ovie/fleet/runs', {
    headers: { authorization: `Bearer ${token}` },
  });

describe('authenticateFleetLedgerCaller', () => {
  it('accepts a JovieInc GitHub Actions OIDC token for the ledger audience', async () => {
    const token = await sign({ repository_owner: 'JovieInc' });
    expect(
      await authenticateFleetLedgerCaller(req(token), {
        github,
        summer: async () => false,
      })
    ).toEqual({
      kind: 'github',
      subject: 'repo:JovieInc/Jovie:ref:refs/heads/main',
    });
  });

  it('rejects another owner or another audience', async () => {
    expect(
      await authenticateFleetLedgerCaller(
        req(await sign({ repository_owner: 'Evil' })),
        { github, summer: async () => false }
      )
    ).toBeNull();
    expect(
      await authenticateFleetLedgerCaller(
        req(await sign({ repository_owner: 'JovieInc' }, 'other')),
        { github, summer: async () => false }
      )
    ).toBeNull();
  });

  it('accepts the configured shared token and rejects others', async () => {
    expect(
      await authenticateFleetLedgerCaller(
        req('fleet-ledger-shared-token-0123456789abcdef'),
        { github, summer: async () => false }
      )
    ).toEqual({ kind: 'token' });
    expect(
      await authenticateFleetLedgerCaller(
        req('fleet-ledger-shared-token-0123456789abcdeX'),
        { github, summer: async () => false }
      )
    ).toBeNull();
    expect(
      await authenticateFleetLedgerCaller(new Request('https://jov.ie/x'), {
        github,
      })
    ).toBeNull();
  });

  it('exposes a route-pipeline access policy that denies with 401', async () => {
    const access = fleetLedgerAccess();
    expect(
      await access.authorize(new Request('https://jov.ie/x') as never)
    ).toEqual({
      ok: false,
      status: 401,
      body: { ok: false, code: 'unauthorized' },
    });
    expect(
      await access.authorize(
        req('fleet-ledger-shared-token-0123456789abcdef') as never
      )
    ).toEqual({ ok: true, auth: { kind: 'token' } });
  });

  it('accepts production Summer only through the injected verifier', async () => {
    const summerJwt = 'aaaaaaaaaa.bbbbbbbbbb.cccccccccc';
    expect(
      await authenticateFleetLedgerCaller(req(summerJwt), {
        github,
        summer: async () => true,
      })
    ).toEqual({ kind: 'summer' });
    expect(
      await authenticateFleetLedgerCaller(req(summerJwt), { github })
    ).toBeNull();
  });
});
