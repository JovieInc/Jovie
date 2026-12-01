import { describe, expect, it } from 'vitest';
import { caseChecks } from '../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import { goldenPathFunnelView } from './golden-path-funnel';
import {
  PROD_GOLDEN_PATH_LEDGER_CONTRACT,
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  type ProdGoldenPathLedger,
  type ProdGoldenPathReceipt,
} from './prod-golden-path-ledger';

const liveSha = 'a'.repeat(40);
const checkedAt = '2026-11-24T23:00:00.000Z';
const now = Date.parse('2026-11-25T00:00:00.000Z');

function receipt(
  surface: ProdGoldenPathReceipt['surface'],
  overrides: Partial<ProdGoldenPathReceipt> = {}
): ProdGoldenPathReceipt {
  const deploymentId = overrides.deploymentId ?? 'dpl_1';
  const checks = caseChecks(
    surface,
    overrides.carriedFrom?.sha ?? overrides.sha ?? liveSha
  ) as ProdGoldenPathReceipt['checks'];
  return {
    schema: PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
    surface,
    status: 'passed',
    sha: liveSha,
    deploymentId,
    startedAt: checkedAt,
    endedAt: checkedAt,
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/45509173185',
    screenIds: [],
    identity: 'anonymous',
    checks: checks.map(check => ({
      ...check,
      evidence:
        check.evidence?.environment === 'production'
          ? { ...check.evidence, deploymentId }
          : check.evidence,
    })),
    blocker: null,
    issueUrl: null,
    observations: [],
    ...overrides,
  };
}

function ledger(...receipts: ProdGoldenPathReceipt[]): ProdGoldenPathLedger {
  return {
    schemaVersion: 1,
    contract: PROD_GOLDEN_PATH_LEDGER_CONTRACT,
    updatedAt: checkedAt,
    surfaces: Object.fromEntries(
      receipts.map(latest => [
        latest.surface,
        { latest, lastPassedSha: null, history: [] },
      ])
    ),
  };
}

describe('Golden Path funnel', () => {
  it('isolates the first current failure and keeps separately verified stages green', () => {
    const view = goldenPathFunnelView(
      ledger(
        receipt('public-profile', { status: 'failed' }),
        receipt('claim', { status: 'failed' }),
        receipt('signup-signin'),
        receipt('checkout', { sha: 'b'.repeat(40) }),
        receipt('onboarding', { endedAt: '2026-11-23T00:00:00.000Z' }),
        receipt('chat', { endedAt: '2026-11-26T00:00:00.000Z' }),
        receipt('landing', {
          checks: [{ ...receipt('landing').checks[0], status: 'skipped' }],
        })
      ),
      liveSha,
      now
    );

    expect(view.bottleneckId).toBe('public-profile');
    expect(view.stages.map(stage => stage.status)).toEqual([
      'failed',
      'failed',
      'verified',
      'stale',
      'verified',
      'unknown',
      'skipped',
      'unknown',
    ]);
  });

  it('keeps a pass on the live build and deployment verified however old it is', () => {
    // Tim, 2026-11-28: a certification expires only when the code changes.
    const weekOld = '2026-11-18T00:00:00.000Z';
    const view = goldenPathFunnelView(
      ledger(
        receipt('public-profile', {
          deploymentId: 'dpl_current',
          endedAt: weekOld,
        })
      ),
      liveSha,
      now,
      'dpl_current'
    );
    expect(view.stages[0].status).toBe('verified');
  });

  it('invalidates the same pass once the live build changes', () => {
    const view = goldenPathFunnelView(
      ledger(receipt('public-profile')),
      'b'.repeat(40),
      now
    );
    expect(view.stages[0].status).toBe('stale');
  });

  it('does not color stages or invent a bottleneck if the live build is unknown', () => {
    const view = goldenPathFunnelView(
      ledger(receipt('public-profile')),
      null,
      now
    );
    expect(view.bottleneckId).toBeNull();
    expect(view.stages.every(stage => stage.status === 'unknown')).toBe(true);
  });

  it('expires same-commit evidence from a different deployment', () => {
    const view = goldenPathFunnelView(
      ledger(receipt('public-profile', { deploymentId: 'dpl_previous' })),
      liveSha,
      now,
      'dpl_current'
    );
    expect(view.stages[0].status).toBe('stale');
  });

  it('keeps skipped and historical failures out of the bottleneck ranking', () => {
    const view = goldenPathFunnelView(
      ledger(
        receipt('public-profile', { status: 'failed', sha: 'b'.repeat(40) }),
        receipt('signup-signin', {
          checks: [
            { ...receipt('signup-signin').checks[0], status: 'skipped' },
          ],
        })
      ),
      liveSha,
      now
    );
    expect(view.bottleneckId).toBeNull();
    expect(view.stages[0]).toMatchObject({ status: 'stale' });
    expect(view.stages[2]).toMatchObject({ status: 'skipped' });
  });

  it.each([
    'empty',
    'missing-case',
    'missing-identity',
    'wrong-build',
    'wrong-environment',
    'wrong-deployment',
  ] as const)('blocks a same-release passed marker with %s proof', kind => {
    const valid = receipt('landing');
    const checks =
      kind === 'empty'
        ? []
        : kind === 'missing-case'
          ? valid.checks.slice(0, 1)
          : valid.checks.map((check, index) =>
              index === 0
                ? {
                    ...check,
                    evidence:
                      kind === 'missing-identity'
                        ? null
                        : {
                            ...check.evidence!,
                            ...(kind === 'wrong-build'
                              ? { appSha: 'b'.repeat(40) }
                              : {}),
                            ...(kind === 'wrong-environment'
                              ? {
                                  environment: 'preview' as const,
                                  origin: 'https://isolated.vercel.app',
                                  deploymentId: 'dpl_preview',
                                }
                              : {}),
                            ...(kind === 'wrong-deployment'
                              ? { deploymentId: 'dpl_wrong' }
                              : {}),
                          },
                  }
                : check
            );
    const view = goldenPathFunnelView(
      ledger(receipt('landing', { checks })),
      liveSha,
      now,
      'dpl_1'
    );
    expect(view.stages.find(stage => stage.id === 'landing')?.status).toBe(
      'blocked'
    );
    expect(view.bottleneckId).toBe('landing');
  });

  it('keeps production and isolated Preview provenance visible on a qualified stage', () => {
    const view = goldenPathFunnelView(
      ledger(receipt('checkout')),
      liveSha,
      now,
      'dpl_1'
    );
    const checkout = view.stages.find(stage => stage.id === 'checkout');
    expect(checkout?.status).toBe('verified');
    expect(checkout?.detail).toContain('production');
    expect(checkout?.detail).toContain('https://jov.ie');
    expect(checkout?.detail).toContain('preview');
    expect(checkout?.detail).toContain('https://staging-fixture.vercel.app');
    expect(view.caption).toContain('proof environments');
  });

  it('shows the actually exercised build when qualified evidence is carried forward', () => {
    const view = goldenPathFunnelView(
      ledger(
        receipt('checkout', {
          carriedFrom: {
            sha: 'b'.repeat(40),
            endedAt: checkedAt,
            runUrl: null,
          },
        })
      ),
      liveSha,
      now,
      'dpl_1'
    );
    const checkout = view.stages.find(stage => stage.id === 'checkout');
    expect(checkout?.status).toBe('verified');
    expect(checkout?.detail).toContain('build bbbbbbbb');
    expect(checkout?.detail).not.toContain('build aaaaaaaa');
    expect(view.caption).toContain('Live production build aaaaaaaa');
  });
});
