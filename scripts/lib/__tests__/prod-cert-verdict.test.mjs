// ci-lane: script-contract-vitest group=prod-cert-browser
import { describe, expect, it, vi } from 'vitest';
import { certificationExitCode, fileOverallIssue } from '../../prod-cert.mjs';
import {
  certificationVerdict,
  runProductionCertification,
  SURFACE_IDS,
} from '../prod-cert.mjs';
import { coneScoreboard } from '../prod-cone-cases.mjs';
import { caseChecks, fakeFetch, SHA, T } from './fixtures/prod-cert-fakes.mjs';

const evidence = {
  environment: 'production',
  appSha: SHA,
  harnessSha: 'c'.repeat(40),
  deploymentId: 'dpl_1',
  origin: 'https://jov.ie',
};
const step = (surface, id, identity = evidence) => ({
  surface,
  id,
  status: 'passed',
  startedAt: T,
  endedAt: T,
  summary: 'observed outcome',
  evidence: identity,
});
const receipts = (complete = false) =>
  SURFACE_IDS.map(surface => ({
    surface,
    status: 'passed',
    sha: SHA,
    deploymentId: 'dpl_1',
    looks: null,
    checks: caseChecks(surface).filter(
      check => complete || check.id !== 'cone-claim-intent-survives-auth'
    ),
  }));

describe('golden-path certification truth contract', () => {
  it('does not certify eight green surfaces while required cases are uncovered', () => {
    const result = certificationVerdict(receipts(), { servedSha: SHA });
    expect(coneScoreboard(receipts()).counts.uncovered).toBeGreaterThan(0);
    expect(result.certified).toBe(false);
    expect(result.casesNotGreen.length).toBeGreaterThan(0);
  });

  it('does not close the overall issue from green surfaces with uncovered cases', async () => {
    const close = vi.fn();
    const upsert = vi.fn().mockResolvedValue({ ok: true });
    const current = receipts();
    await fileOverallIssue(certificationVerdict(current, { servedSha: SHA }), {
      scoreboard: coneScoreboard(current),
      deps: { close, upsert },
    });
    expect(close).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledOnce();
  });

  it.each([
    ['missing identity', undefined],
    ['another app build', { ...evidence, appSha: 'b'.repeat(40) }],
    ['another deployment', { ...evidence, deploymentId: 'dpl_other' }],
    [
      'preview public serving proof',
      {
        ...evidence,
        environment: 'preview',
        origin: 'https://staging-fixture.vercel.app',
      },
    ],
  ])(
    'blocks %s without stamping the check as production proof',
    async (_, identity) => {
      const browser = {
        ...step('landing', 'landing-claim-handoff'),
        evidence: identity,
      };
      const result = await runProductionCertification({
        fetchImpl: fakeFetch(),
        surfaces: ['landing'],
        steps: [browser],
        producerSourceSha: evidence.harnessSha,
      });
      const check = result.receipts[0].checks.find(c => c.id === browser.id);
      expect(check.status).toBe('blocked');
      expect(check.failureClass).toBe('evidence');
      expect(check.evidence).toEqual(identity ?? null);
    }
  );

  it('qualifies all 31 named cases with their actual environments and exits zero', () => {
    const result = certificationVerdict(receipts(true), { servedSha: SHA });
    expect(result.certified).toBe(true);
    expect(result.scoreboard.counts).toMatchObject({ total: 31, passed: 31 });
    expect(
      result.scoreboard.cases.find(
        c => c.id === 'cone-claim-intent-survives-auth'
      ).evidence.environment
    ).toBe('preview');
    expect(certificationExitCode(result)).toBe(0);
  });

  it('keeps functional certification and visual approval separate', () => {
    const current = receipts(true);
    current[0].looks = {
      status: 'failed',
      checks: [{ id: 'pen.matches-production', status: 'failed' }],
    };
    const result = certificationVerdict(current, { servedSha: SHA });
    expect(result.certified).toBe(true);
    expect(result.visual.status).toBe('failed');
  });

  it.each([
    ['checkout', 'paid-journey-reset-readback'],
    ['claim', 'claim-journey-reset-readback'],
  ])(
    'requires %s cleanup readback after journey proof',
    (surface, cleanupId) => {
      const current = receipts(true).map(r => ({
        ...r,
        checks: r.checks.filter(c => c.id !== cleanupId),
      }));
      const result = certificationVerdict(current, { servedSha: SHA });
      expect(result.scoreboard.counts.passed).toBe(30);
      expect(result.certified).toBe(false);
      expect(result.notGreen).toContainEqual(
        expect.objectContaining({
          surface,
          why: expect.stringContaining(cleanupId),
        })
      );
    }
  );

  it.each(['blocked', 'skipped', 'unknown'])(
    'never exits zero for %s required proof',
    status => {
      const current = receipts(true);
      current
        .find(r => r.surface === 'claim')
        .checks.find(c => c.id === 'cone-claim-intent-survives-auth').status =
        status;
      const result = certificationVerdict(current, { servedSha: SHA });
      expect(result.certified).toBe(false);
      expect(certificationExitCode(result)).toBe(1);
    }
  );

  it('retains exact observed identity when a production check qualifies', async () => {
    const result = await runProductionCertification({
      fetchImpl: fakeFetch(),
      surfaces: ['landing'],
      steps: [step('landing', 'landing-claim-handoff')],
      producerSourceSha: evidence.harnessSha,
    });
    expect(
      result.receipts[0].checks.find(c => c.id === 'landing-claim-handoff')
    ).toMatchObject({ status: 'passed', evidence });
  });
});
