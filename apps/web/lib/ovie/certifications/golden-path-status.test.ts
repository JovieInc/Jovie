import { describe, expect, it } from 'vitest';
import {
  caseChecks,
  evidence,
} from '../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import { goldenPathStatus } from './golden-path-status';
import type {
  ProdGoldenPathLedger,
  ProdGoldenPathReceipt,
} from './prod-golden-path-ledger';

const NOW = new Date('2026-11-01T12:00:00.000Z');
const receipt = (
  surface: string,
  status: 'passed' | 'failed' | 'blocked',
  endedAt: string,
  extra: Partial<ProdGoldenPathReceipt> = {}
) =>
  ({
    schema: 'jovie.prod-golden-path-receipt/v1',
    surface,
    status,
    sha: 'a'.repeat(40),
    deploymentId: 'dpl_1',
    startedAt: endedAt,
    endedAt,
    runUrl: null,
    screenIds: [],
    identity: 'anonymous',
    checks:
      status === 'failed'
        ? [
            {
              id: 'cta-visible',
              status: 'failed',
              startedAt: endedAt,
              endedAt,
              summary: 'x',
            },
          ]
        : caseChecks(
            surface,
            extra.carriedFrom?.sha ?? extra.sha ?? 'a'.repeat(40)
          ),
    blocker: status === 'blocked' ? 'no fixture' : null,
    issueUrl: null,
    observations: [],
    ...extra,
  }) as unknown as ProdGoldenPathReceipt;
const ledger = (
  records: Record<string, ProdGoldenPathReceipt>
): ProdGoldenPathLedger => ({
  schemaVersion: 1,
  contract: 'jovie.prod-golden-path-ledger/v1',
  updatedAt: NOW.toISOString(),
  surfaces: Object.fromEntries(
    Object.entries(records).map(([id, latest]) => [
      id,
      { latest, lastPassedSha: null, history: [] },
    ])
  ),
});

describe('goldenPathStatus', () => {
  it('reports every surface; no ledger is missing, never certified', () => {
    const out = goldenPathStatus(null, NOW);
    expect(out).toMatchObject({ ledger: 'missing', total: 8, certified: 0 });
    expect(out.surfaces.every(s => s.status === 'missing')).toBe(true);
  });
  it('certifies passes on the served release and keeps failed, blocked and expired apart', () => {
    const out = goldenPathStatus(
      ledger({
        // Weeks old, same release: still certified (JOV-14402, no decay).
        landing: receipt('landing', 'passed', '2026-10-01T10:00:00.000Z'),
        // An older release's pass: superseded, so expired.
        claim: receipt('claim', 'passed', '2026-10-30T10:00:00.000Z', {
          sha: 'b'.repeat(40),
        }),
        checkout: receipt('checkout', 'failed', '2026-11-01T11:00:00.000Z'),
        chat: receipt('chat', 'blocked', '2026-11-01T11:00:00.000Z'),
      }),
      NOW
    );
    const by = Object.fromEntries(out.surfaces.map(s => [s.id, s]));
    expect(out.certified).toBe(1);
    expect(by.landing?.status).toBe('certified');
    expect(by.claim?.status).toBe('expired');
    expect(by.checkout).toMatchObject({
      status: 'failed',
      failedChecks: ['cta-visible'],
      sha: 'aaaaaaa',
    });
    expect(by.chat).toMatchObject({ status: 'blocked', blocker: 'no fixture' });
    expect(by['public-profile']?.status).toBe('missing');
  });

  it('maps the original paid checkout and persisted activation proof without inventing outreach', () => {
    const out = goldenPathStatus(
      ledger({
        checkout: receipt('checkout', 'passed', NOW.toISOString()),
        onboarding: receipt('onboarding', 'passed', NOW.toISOString()),
      }),
      NOW
    );
    const by = Object.fromEntries(out.steps.map(step => [step.id, step]));
    expect(by['hosted-test-checkout']?.status).toBe('passed');
    expect(by['paid-value']?.status).toBe('passed');
    expect(by.outreach?.status).toBe('missing');
    expect(out).toMatchObject({
      stepsContract: 'jovie.legacy-golden-path-steps/v1',
      stepsTotal: 10,
    });
    expect(out.certificate).toMatchObject({
      contract: 'jovie.release-functional-certification/v1',
      certified: false,
      scoreboard: { total: 31 },
    });
  });

  it.each([
    ['cleanup', 'checkout', 'paid-journey-reset-readback'],
    ['persisted activation', 'onboarding', 'cone-activation-visible-path'],
    ['reload recovery', 'onboarding', 'cone-activation-no-dead-end'],
  ] as const)(
    'requires %s before the paid-value summary passes',
    (_reason, surface, checkId) => {
      const records = {
        checkout: receipt('checkout', 'passed', NOW.toISOString()),
        onboarding: receipt('onboarding', 'passed', NOW.toISOString()),
      };
      records[surface] = {
        ...records[surface],
        checks: records[surface].checks.filter(check => check.id !== checkId),
      };
      const out = goldenPathStatus(ledger(records), NOW);
      expect(
        out.steps.find(step => step.id === 'hosted-test-checkout')?.status
      ).toBe('passed');
      expect(out.steps.find(step => step.id === 'paid-value')?.status).toBe(
        'missing'
      );
    }
  );

  it.each([
    ['hosted-test-checkout', 'cone-checkout-payment-is-authority'],
    ['paid-value', 'paid-journey-reset-readback'],
  ] as const)(
    'blocks %s when a required paid proof has no qualified identity',
    (stepId, checkId) => {
      const checkout = receipt('checkout', 'passed', NOW.toISOString());
      const out = goldenPathStatus(
        ledger({
          checkout: {
            ...checkout,
            checks: checkout.checks.map(check =>
              check.id === checkId ? { ...check, evidence: null } : check
            ),
          },
          onboarding: receipt('onboarding', 'passed', NOW.toISOString()),
        }),
        NOW
      );
      expect(out.steps.find(step => step.id === stepId)?.status).toBe(
        'blocked'
      );
    }
  );
});

describe('golden-path steps from checks[] (prod-cert receipts, 2026-11-01 run on 1283d1e)', () => {
  const at = '2026-11-01T11:00:00.000Z';
  const r = (
    surface: string,
    status: 'passed' | 'failed',
    checks: [string, string][],
    extra: Partial<ProdGoldenPathReceipt> = {}
  ) =>
    ({
      ...receipt(surface, status, at, extra),
      checks: checks.map(([id, s]) => ({
        id,
        status: s,
        startedAt: at,
        endedAt: at,
        summary: '',
        evidence: evidence(
          extra.carriedFrom?.sha ?? extra.sha ?? 'a'.repeat(40)
        ),
      })),
    }) as unknown as ProdGoldenPathReceipt;
  it('counts the ten steps, holds skipped outreach, and links the fix PR', () => {
    const out = goldenPathStatus(
      ledger({
        landing: r('landing', 'passed', [
          ['outreach', 'skipped'],
          ['claim-landing', 'passed'],
        ]),
        'signup-signin': r('signup-signin', 'passed', [['start', 'passed']]),
        onboarding: r(
          'onboarding',
          'failed',
          [
            ['qualify-chat', 'failed'],
            ['profile-reveal', 'passed'],
          ],
          {
            blocker:
              'Spotify picker drops keystrokes after the first (fix #24190, not yet live).',
            issueUrl: 'https://github.com/JovieInc/Jovie/pull/24190',
          }
        ),
        claim: r('claim', 'passed', [['claim-decision', 'passed']]),
        checkout: r(
          'checkout',
          'failed',
          [
            ['upgrade', 'passed'],
            ['hosted-test-checkout', 'passed'],
            ['paid-value', 'failed'],
          ],
          { blocker: 'Paid value has no receipt.' }
        ),
        chat: r('chat', 'failed', [['first-use', 'failed']], {
          blocker: 'Returning canary quota exhausted.',
        }),
      }),
      NOW
    );
    expect(out.stepsPassed).toBe(5);
    const by = Object.fromEntries(out.steps.map(s => [s.id, s]));
    expect(by.outreach?.status).toBe('held');
    expect(by['hosted-test-checkout']?.status).toBe('missing');
    expect(by['qualify-chat']).toMatchObject({
      status: 'failed',
      fixPr: 24190,
    });
    expect(by['paid-value']).toMatchObject({ status: 'failed', fixPr: null });
    expect(by['first-use']?.status).toBe('failed');
  });
  it('does not replace the original paid journey with generic legacy pass markers', () => {
    const out = goldenPathStatus(
      ledger({
        checkout: r('checkout', 'passed', [
          ['hosted-test-checkout', 'passed'],
          ['paid-value', 'passed'],
        ]),
        onboarding: receipt('onboarding', 'passed', at),
      }),
      NOW
    );
    for (const id of ['hosted-test-checkout', 'paid-value']) {
      expect(out.steps.find(step => step.id === id)?.status).toBe('missing');
    }
    expect(out.certificate.certified).toBe(false);
  });
  it('a blocked check is blocked, not a failure', () => {
    const at = '2026-11-01T11:00:00.000Z';
    const rec = {
      ...receipt('chat', 'failed', at, { blocker: 'canary quota' }),
      checks: [
        {
          id: 'first-use',
          status: 'blocked',
          startedAt: at,
          endedAt: at,
          summary: '',
        },
      ],
    } as unknown as ProdGoldenPathReceipt;
    const out = goldenPathStatus(ledger({ chat: rec }), NOW);
    expect(out.steps.find(s => s.id === 'first-use')).toMatchObject({
      status: 'blocked',
      fixPr: null,
    });
  });

  it('projects real prod-cert check IDs into steps and counts a carried receipt as its pass', () => {
    const older = '2026-10-20T13:00:00.000Z';
    const out = goldenPathStatus(
      ledger({
        claim: r('claim', 'failed', [
          ['claim-renders', 'passed'],
          ['claim-param-renders', 'passed'],
          ['start-renders', 'passed'],
          ['start-preserves-handle', 'passed'],
          ['start-chat-first-reply', 'passed'],
          ['golden-path-preview-has-release', 'passed'],
          ['claimed-profile-owned', 'passed'],
          ['pen.design-exists', 'failed'],
        ]),
        onboarding: r('onboarding', 'passed', [
          ['fresh-user-onboarding-first-value', 'passed'],
        ]),
        chat: r('chat', 'passed', [['first-reply', 'passed']]),
        checkout: r('checkout', 'failed', [
          ['offer-canonical-pricing', 'passed'],
          ['checkout-entry-renders', 'passed'],
          ['fresh-user-checkout-entry', 'blocked'],
        ]),
        landing: receipt('landing', 'passed', older, { sha: 'b'.repeat(40) }),
        smartlink: receipt('smartlink', 'passed', 'not-a-timestamp'),
      }),
      NOW
    );
    const stepsById = Object.fromEntries(out.steps.map(s => [s.id, s]));
    expect(stepsById['claim-landing']?.status).toBe('passed');
    expect(stepsById.start?.status).toBe('passed');
    expect(stepsById['qualify-chat']?.status).toBe('passed');
    expect(stepsById['profile-reveal']?.status).toBe('passed');
    expect(stepsById['claim-decision']?.status).toBe('passed');
    expect(stepsById['first-use']?.status).toBe('passed');
    expect(stepsById.upgrade).toMatchObject({
      status: 'blocked',
      surface: 'checkout',
    });
    expect(stepsById.outreach?.status).toBe('missing');
    expect(stepsById['hosted-test-checkout']?.status).toBe('missing');
    expect(stepsById['paid-value']?.status).toBe('missing');
    expect(out.stepsPassed).toBe(6);

    const surfacesById = Object.fromEntries(out.surfaces.map(s => [s.id, s]));
    expect(surfacesById.landing?.status).toBe('expired');
    expect(surfacesById.smartlink?.status).toBe('certified');
  });

  it('does not invent missing journey proof from a carried surface marker', () => {
    const carried = {
      ...receipt('chat', 'passed', '2026-11-01T11:00:00.000Z'),
      checks: [
        {
          id: 'carried-forward',
          status: 'passed',
          startedAt: '2026-11-01T11:00:00.000Z',
          endedAt: '2026-11-01T11:00:00.000Z',
          summary: 'untouched',
        },
      ],
      carriedFrom: {
        sha: 'b'.repeat(40),
        endedAt: '2026-10-30T11:00:00.000Z',
        runUrl: null,
      },
    } as unknown as ProdGoldenPathReceipt;
    const out = goldenPathStatus(
      ledger({
        chat: carried,
        onboarding: r('onboarding', 'passed', [
          ['fresh-user-onboarding-first-value', 'passed'],
        ]),
      }),
      NOW
    );
    expect(out.steps.find(s => s.id === 'first-use')?.status).toBe('missing');
    expect(out.surfaces.find(s => s.id === 'chat')?.status).toBe('blocked');
  });
});
