import { describe, expect, it } from 'vitest';
import { decideCarry } from '../golden-path-cert-reuse.mjs';
import { runProductionCertification, SURFACE_IDS } from '../prod-cert.mjs';
import {
  certEvidenceFromEnvironment,
  evidenceProblem,
  isCertEvidence,
  qualifyCheck,
} from '../prod-cert-evidence.mjs';
import {
  caseChecks,
  evidence,
  HARNESS_SHA,
  SHA,
  T,
} from './fixtures/prod-cert-fakes.mjs';

describe('release evidence identity', () => {
  it('rejects malformed deployment IDs and unrelated deployed origins', () => {
    expect(isCertEvidence({ ...evidence(), deploymentId: 'garbage' })).toBe(
      false
    );
    expect(
      isCertEvidence({
        ...evidence(SHA, 'preview'),
        origin: 'https://unrelated.example',
      })
    ).toBe(false);
  });
  it.each(['preview', null])(
    'does not stamp a %s origin as production',
    async environment => {
      const result = await runProductionCertification({
        surfaces: ['landing'],
        producerSourceSha: HARNESS_SHA,
        fetchImpl: async url => {
          expect(new URL(url).pathname).toBe('/api/health/build-info');
          return new Response(
            JSON.stringify({
              commitSha: SHA,
              deploymentId: 'dpl_1',
              environment,
            })
          );
        },
      });
      expect(result.receipts[0].status).toBe('blocked');
      expect(result.receipts[0].checks[0]).toMatchObject({
        id: 'served-environment-production',
        failureClass: 'evidence',
      });
    }
  );

  it('accepts the observed immutable production URL and independent harness SHA', () => {
    const identity = {
      ...evidence(),
      origin: 'https://jovie-production-abc.vercel.app',
    };
    expect(isCertEvidence(identity)).toBe(true);
    expect(
      evidenceProblem(
        { id: 'landing-renders', evidence: identity },
        'landing',
        {
          appSha: SHA,
          deploymentId: 'dpl_1',
        }
      )
    ).toBeNull();
  });

  it('keeps same-build isolated Preview proof without relabeling it production', () => {
    const check = caseChecks('claim').find(
      c => c.id === 'cone-claim-intent-survives-auth'
    );
    expect(
      qualifyCheck(check, 'claim', { appSha: SHA, deploymentId: 'dpl_1' })
    ).toMatchObject({
      status: 'passed',
      evidence: { environment: 'preview', deploymentId: 'dpl_preview' },
    });
    expect(
      qualifyCheck(check, 'claim', {
        appSha: 'b'.repeat(40),
        deploymentId: 'dpl_1',
      })
    ).toMatchObject({
      status: 'blocked',
      failureClass: 'evidence',
      evidence: check.evidence,
    });
  });

  it('does not construct identity by borrowing the aggregator build', () => {
    const env = {
      EXPECTED_VERCEL_ENVIRONMENT: 'preview',
      EXPECTED_COMMIT_SHA: SHA,
      PROD_CERT_HARNESS_SHA: HARNESS_SHA,
      PROD_CERT_DEPLOYMENT_ID: 'dpl_preview',
      EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: 'https://staging-fixture.vercel.app',
    };
    expect(certEvidenceFromEnvironment(env)).toEqual(evidence(SHA, 'preview'));
    expect(
      certEvidenceFromEnvironment({ ...env, PROD_CERT_HARNESS_SHA: undefined })
    ).toBeNull();
    expect(
      certEvidenceFromEnvironment({
        ...env,
        EXPECTED_VERCEL_DEPLOYMENT_ORIGIN:
          'https://staging-fixture.vercel.app/path',
      })
    ).toBeNull();
  });

  it('re-certifies legacy bare pass refs instead of inventing carried proof', () => {
    const plan = decideCarry({
      servedSha: SHA,
      nowMs: Date.parse(T),
      touched: () => ({ all: false, steps: [] }),
      ledger: {
        servedSha: SHA,
        surfaces: Object.fromEntries(
          SURFACE_IDS.map(surface => [
            surface,
            {
              lastPassed: { sha: SHA, endedAt: T, runUrl: null },
            },
          ])
        ),
      },
    });
    expect(plan.current).toEqual([]);
    expect(plan.carried).toEqual([]);
    expect(plan.recertify).toHaveLength(8);
    expect(
      plan.recertify.every(row => row.why.includes('lacks reusable proof'))
    ).toBe(true);
  });
});
