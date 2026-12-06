// ci-lane: script-contract-vitest group=prod-cert-browser
import { describe, expect, it } from 'vitest';
import { decideCarry } from '../golden-path-cert-reuse.mjs';
import {
  certificationVerdict,
  EXPECTED_BROWSER_CHECKS,
  runProductionCertification,
  SURFACE_IDS,
} from '../prod-cert.mjs';
import { carriedReceipts } from '../prod-cert-carry.mjs';
import {
  certEvidenceFromEnvironment,
  evidenceProblem,
  isCertEvidence,
  qualifyCheck,
  qualifyCollectedCheck,
} from '../prod-cert-evidence.mjs';
import { collectPreviewTrack } from '../prod-cert-preview-tracks.mjs';
import {
  caseChecks,
  check,
  evidence,
  fakeFetch,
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

describe('terminal Preview producer qualification', () => {
  const browserSteps = () =>
    SURFACE_IDS.flatMap(surface => {
      const checks = new Map(caseChecks(surface).map(row => [row.id, row]));
      for (const id of EXPECTED_BROWSER_CHECKS[surface] ?? []) {
        if (!checks.has(id)) checks.set(id, check('passed', id));
      }
      return [...checks.values()].map(row => ({ surface, ...row }));
    });
  const collect = previewJobStatus =>
    runProductionCertification({
      fetchImpl: fakeFetch(),
      now: () => T,
      producerSourceSha: HARNESS_SHA,
      authStatus: 'passed',
      previewJobStatus,
      steps: browserSteps(),
    });

  it.each(['failure', 'cancelled', 'skipped', 'unknown', undefined])(
    'keeps observed Preview passes provisional after terminal result %s',
    async status => {
      const { receipts } = await collect(status);
      const checks = receipts.flatMap(receipt => receipt.checks);
      const preview = checks.filter(
        row => row.evidence?.environment === 'preview'
      );
      expect(preview.length).toBeGreaterThan(0);
      for (const row of preview) {
        expect(row).toMatchObject({
          status: 'blocked',
          failureClass: 'harness',
          evidence: evidence(SHA, 'preview'),
        });
        expect(row.summary).toContain(
          `Preview producer job ${status ?? 'unknown'}`
        );
        expect(row.summary).toContain('observed passed:');
      }
      expect(
        checks
          .filter(row => row.evidence?.environment === 'production')
          .every(row => row.status === 'passed')
      ).toBe(true);
      const persisted = JSON.parse(JSON.stringify(receipts));
      // The API uses this same verdict over persisted latest checks. Even a
      // stale aggregate pass cannot reconstruct green from blocked rows.
      const verdict = certificationVerdict(
        persisted.map(receipt => ({ ...receipt, status: 'passed' })),
        { servedSha: SHA }
      );
      expect(verdict.certified).toBe(false);
      expect(verdict.scoreboard.counts.total).toBe(31);
      expect(verdict.scoreboard.counts.blocked).toBeGreaterThan(0);
    }
  );

  it('qualifies all 31 cases only after Preview producer integrity succeeds', async () => {
    const { receipts } = await collect('success');
    expect(certificationVerdict(receipts, { servedSha: SHA })).toMatchObject({
      certified: true,
      scoreboard: { counts: { total: 31, passed: 31 } },
    });
  });

  it('keeps observed claim passes when integrity is success even if checkout failed in-process', async () => {
    const claimPass = {
      surface: 'claim',
      ...caseChecks('claim').find(
        row => row.id === 'cone-claim-intent-survives-auth'
      ),
    };
    const checkoutFail = {
      surface: 'checkout',
      ...caseChecks('checkout').find(
        row => row.id === 'cone-checkout-payment-is-authority'
      ),
      status: 'failed',
      failureClass: 'provider',
      summary: 'Stripe TEST provider route blocked: alias-build-mismatch',
    };
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      now: () => T,
      producerSourceSha: HARNESS_SHA,
      authStatus: 'passed',
      // Workflow maps producer_integrity=success when steps were recorded.
      previewJobStatus: 'success',
      steps: [claimPass, checkoutFail],
      surfaces: ['claim', 'checkout'],
    });
    const checks = new Map(
      receipts.flatMap(receipt => receipt.checks).map(row => [row.id, row])
    );
    expect(checks.get('cone-claim-intent-survives-auth')).toMatchObject({
      status: 'passed',
      evidence: evidence(SHA, 'preview'),
    });
    expect(checks.get('cone-checkout-payment-is-authority')).toMatchObject({
      status: 'failed',
      failureClass: 'provider',
    });
  });

  it('requires the isolated Preview transcript readback for the free onboarding case', () => {
    const id = 'onboarding-anonymous-transcript-readback';
    const target = { appSha: SHA, deploymentId: 'dpl_1' };
    const transcript = {
      ...check('passed', id),
      evidence: evidence(SHA, 'preview'),
    };
    expect(
      qualifyCollectedCheck(transcript, 'onboarding', target, 'success')
    ).toEqual(transcript);
    expect(
      qualifyCollectedCheck(transcript, 'onboarding', target, 'failure')
    ).toMatchObject({
      status: 'blocked',
      failureClass: 'harness',
    });
    expect(
      qualifyCollectedCheck(
        { ...transcript, evidence: evidence() },
        'onboarding',
        target,
        'success'
      )
    ).toMatchObject({
      status: 'blocked',
      failureClass: 'evidence',
    });
    expect(
      qualifyCollectedCheck(
        transcript,
        'onboarding',
        { ...target, appSha: HARNESS_SHA },
        'success'
      )
    ).toMatchObject({
      status: 'blocked',
      failureClass: 'evidence',
    });
    const missing = caseChecks('onboarding').filter(check => check.id !== id);
    const verdict = certificationVerdict(
      [
        {
          surface: 'onboarding',
          status: 'passed',
          sha: SHA,
          deploymentId: target.deploymentId,
          checks: missing,
        },
      ],
      { servedSha: SHA }
    );
    expect(verdict.notGreen).toContainEqual(
      expect.objectContaining({
        surface: 'onboarding',
        why: expect.stringContaining(id),
      })
    );
  });

  it.each(['failed', 'blocked'])(
    'preserves the original %s result and cause from an unsuccessful job',
    status => {
      const original = {
        ...caseChecks('claim').find(
          row => row.id === 'cone-claim-intent-survives-auth'
        ),
        status,
        failureClass: 'provider',
        summary: 'original operation did not complete',
      };
      expect(
        qualifyCollectedCheck(
          original,
          'claim',
          { appSha: SHA, deploymentId: 'dpl_1' },
          'failure'
        )
      ).toEqual(original);
    }
  );

  it('retains Preview measurements but blocks their provisional jank pass', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      producerSourceSha: HARNESS_SHA,
      previewJobStatus: 'failure',
      surfaces: ['claim'],
      steps: [
        {
          kind: 'observation',
          surface: 'claim',
          contractId: 'jank.cls',
          dimension: 'responsiveness:claim',
          value: 0,
          unit: 'ratio',
          evidence: evidence(SHA, 'preview'),
        },
      ],
    });
    expect(receipts[0].observations[0]).toMatchObject({
      contractId: 'jank.cls',
      value: 0,
    });
    expect(receipts[0].checks.find(row => row.id === 'jank.cls')).toMatchObject(
      {
        status: 'blocked',
        failureClass: 'harness',
        evidence: evidence(SHA, 'preview'),
      }
    );
  });

  it('keeps valid carried Preview proof independent of this producer result', async () => {
    const older = 'b'.repeat(40);
    const plan = decideCarry({
      servedSha: SHA,
      touched: () => ({ all: false, steps: ['landing'] }),
      ledger: {
        servedSha: older,
        surfaces: Object.fromEntries(
          SURFACE_IDS.map(surface => [
            surface,
            {
              lastPassed: {
                sha: older,
                deploymentId: 'dpl_1',
                endedAt: T,
                runUrl: null,
                checks: caseChecks(surface, older),
              },
            },
          ])
        ),
      },
    });
    const { receipts, served } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      producerSourceSha: HARNESS_SHA,
      previewJobStatus: 'failure',
      surfaces: ['landing'],
      steps: browserSteps().filter(row => row.surface === 'landing'),
    });
    const carried = carriedReceipts(plan, { served, now: () => T });
    expect(carried).toHaveLength(7);
    expect(
      certificationVerdict([...receipts, ...carried], { servedSha: SHA })
    ).toMatchObject({
      certified: true,
      scoreboard: { counts: { total: 31, passed: 31 } },
    });
  });
});

describe('independent hosted Checkout producer results', () => {
  const preview = evidence(SHA, 'preview');
  const target = {
    deploymentId: preview.deploymentId,
    origin: preview.origin,
    harnessSha: preview.harnessSha,
  };
  const paid = 'cone-checkout-payment-is-authority';
  const controls = 'cone-checkout-failure-truthful';
  const row = (id, status = 'passed') => ({
    ...check(status, id),
    surface: 'checkout',
    evidence: preview,
  });

  it.each(['controls', 'paid'])(
    'keeps its sibling running when %s fails',
    async failedTrack => {
      const tracks = [
        ['paid', paid, 'paid-journey-reset-readback'],
        ['controls', controls, 'checkout-controls-reset-readback'],
      ];
      const artifacts = new Map();
      const results = await Promise.allSettled(
        tracks.map(async ([track, id, cleanup]) => {
          try {
            artifacts.set(track, [
              row(id, track === failedTrack ? 'failed' : 'passed'),
            ]);
            if (track === failedTrack)
              throw new Error(`Deliberate ${track} failure`);
          } finally {
            artifacts.get(track).push(row(cleanup));
          }
        })
      );
      expect(artifacts.size).toBe(2);
      const steps = tracks.flatMap(([track], i) =>
        collectPreviewTrack(
          artifacts.get(track),
          track,
          results[i].status === 'fulfilled' ? 'success' : 'failure',
          target
        )
      );
      const { receipts } = await runProductionCertification({
        fetchImpl: fakeFetch(),
        now: () => T,
        producerSourceSha: HARNESS_SHA,
        authStatus: 'passed',
        previewJobStatus: 'failure',
        steps,
        surfaces: ['checkout'],
      });
      const checks = new Map(receipts[0].checks.map(item => [item.id, item]));
      for (const [track, id, cleanup] of tracks) {
        expect(checks.get(id)?.status).toBe(
          track === failedTrack ? 'failed' : 'passed'
        );
        expect(checks.get(cleanup)?.status).toBe(
          track === failedTrack ? 'blocked' : 'passed'
        );
        expect(checks.get(id)).not.toHaveProperty('previewProducerStatus');
      }
      expect(receipts[0].status).toBe('failed');
    }
  );

  it('rejects another track’s checks and a different Preview deployment', () => {
    expect(
      collectPreviewTrack([row(controls)], 'paid', 'success', target)
    ).toEqual([]);
    expect(
      collectPreviewTrack([row(paid)], 'controls', 'success', target)
    ).toEqual([]);
    expect(
      collectPreviewTrack([row(paid)], 'paid', 'success', {
        ...target,
        deploymentId: 'dpl_other',
      })
    ).toEqual([
      expect.objectContaining({
        id: paid,
        status: 'blocked',
        failureClass: 'evidence',
      }),
    ]);
  });
});
