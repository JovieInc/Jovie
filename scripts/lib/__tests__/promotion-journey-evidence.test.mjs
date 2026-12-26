import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createRecoveryOverride,
  evaluatePromotion,
  OVERRIDE_TTL_MS,
  validateOverride,
} from '../promotion-journey-evidence.mjs';
import { gradeReleaseRange } from '../release-range-risk.mjs';
import { uncommissioned } from './fixtures/golden-path-commissioning.mjs';
import { runJourneyGate } from './fixtures/promotion-gate-cli.mjs';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const NOW = new Date('2026-10-21T12:00:00.000Z');
const repo = p =>
  readFileSync(resolve(import.meta.dirname, '../../..', p), 'utf8');

const range = (affects = {}, extra = {}) => ({
  schema: 'jovie.release-range-risk/v1',
  baseDeployedSha: 'c'.repeat(40),
  candidateSha: SHA,
  unknown: false,
  paths: [],
  affects: {
    auth: false,
    billing: false,
    publicUi: false,
    proxy: false,
    database: false,
    config: false,
    automation: false,
    ci: false,
    agent: false,
    unknown: false,
    ...affects,
  },
  ...extra,
});
const good = journey => ({
  schema: 'jovie.journey-evidence/v1',
  journey,
  candidateSha: SHA,
  deploymentSha: SHA,
  source: 'playwright-run',
  runId: '123',
  runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/123',
  conclusion: 'success',
  completedAt: '2026-10-21T11:00:00.000Z',
  tests: { total: 4, passed: 4, failed: 0, skipped: 0 },
  providers:
    journey === 'billing'
      ? [{ name: 'stripe', mode: 'test' }]
      : [{ name: 'auth', mode: 'real' }],
  quarantinedExclusions: [],
});
const set = (mutate = {}) => [
  { ...good('auth'), ...(mutate.auth ?? {}) },
  { ...good('billing'), ...(mutate.billing ?? {}) },
];
/** @param {unknown} [r] Deliberately includes malformed range fixtures. */
const run = (evidence, r = range({ billing: true }), extra = {}) =>
  evaluatePromotion({ range: r, evidence, now: NOW, ...extra });

describe('promotion journey gate: valid evidence passes', () => {
  it('admits the new Pro price only with both candidate receipts when live probes still see the old price', () => {
    const priceChange = range(
      { billing: true },
      { paths: ['apps/web/lib/config/plan-prices.ts'] }
    );
    expect(run(set(), priceChange).decision).toBe('pass');
    for (const journey of ['billing', 'auth']) {
      expect(
        run(set({ [journey]: { conclusion: 'failure' } }), priceChange).decision
      ).toBe('blocked');
    }
  });
  it('passes with exact-candidate, fresh, executed auth+billing evidence', () => {
    expect(run(set()).decision).toBe('pass');
  });
  it('requires a full pass even for a range that affects neither journey', () => {
    const r = run([], range());
    expect(r.decision).toBe('blocked');
    expect(r.required).toBe(true);
  });
  it.each(['ci', 'agent'])(
    'even %s-only repairs must pass on their own SHA',
    surface => {
      expect(run([], range({ [surface]: true }))).toMatchObject({
        decision: 'blocked',
        required: true,
      });
    }
  );
});

describe('current evidence cannot be replaced by an older green receipt', () => {
  it.each([null, -1, 'unknown', 0.5])(
    'rejects invalid failed/skipped counters: %s',
    count => {
      expect(
        run(
          set({
            auth: {
              tests: { total: 4, passed: 4, failed: count, skipped: count },
            },
          })
        ).decision
      ).toBe('blocked');
    }
  );

  it.each([
    { schema: 'jovie.release-range-risk/v1' },
    range({}, { affects: {} }),
    range({}, { unknown: null }),
    range({}, { candidateSha: null }),
  ])('does not exempt an incomplete range from journey checks', r => {
    expect(run([], r).decision).toBe('blocked');
  });

  const later = (extra = {}) => ({
    ...good('auth'),
    runId: '124',
    completedAt: '2026-10-21T11:30:00.000Z',
    ...extra,
  });
  it('blocks a later failed execution in either artifact order', () => {
    const evidence = [
      ...set(),
      later({
        conclusion: 'failure',
        tests: { total: 4, passed: 3, failed: 1, skipped: 0 },
      }),
    ];
    expect(run(evidence).decision).toBe('blocked');
    expect(run([...evidence].reverse()).decision).toBe('blocked');
  });
  it('accepts a later successful recovery, not a newer unrelated candidate', () => {
    expect(
      run([
        ...set({ auth: { conclusion: 'failure' } }),
        later(),
        later({
          ...good('billing'),
          runId: '124',
          completedAt: later().completedAt,
        }),
      ]).decision
    ).toBe('pass');
    expect(
      run([...set(), later({ candidateSha: OTHER, conclusion: 'failure' })])
        .decision
    ).toBe('pass');
  });
  it('blocks conflicting newest executions with equal or unknown chronology', () => {
    expect(
      run([...set(), { ...good('auth'), conclusion: 'failure' }]).decision
    ).toBe('blocked');
    expect(
      run([...set(), later({ completedAt: 'invalid', conclusion: 'failure' })])
        .decision
    ).toBe('blocked');
  });
});

describe('promotion journey gate: evidence is keyed by the exact candidate, not a clock', () => {
  // Tim, 2026-11-28: a certification expires only when the code changes. The
  // candidate SHA is the dependency key (the whole tree the journeys ran on).
  it('keeps exact-candidate evidence valid however old it is', () => {
    const old = { completedAt: '2026-10-14T11:00:00.000Z' };
    const r = run(set({ auth: old, billing: old }));
    expect(r.decision).toBe('pass');
    expect(r.reasons).toEqual([]);
  });
  it('invalidates the same evidence once the candidate code changes', () => {
    const r = run(set(), { ...range({ billing: true }), candidateSha: OTHER });
    expect(r.decision).toBe('blocked');
    expect(r.perJourney.auth).toContain(
      'evidence is not for the exact candidate SHA'
    );
    expect(r.perJourney.billing).toContain(
      'evidence is not for the exact candidate SHA'
    );
  });
  it('still blocks evidence dated in the future', () => {
    const r = run(
      set({ billing: { completedAt: '2026-10-22T12:00:00.000Z' } })
    );
    expect(r.decision).toBe('blocked');
    expect(r.perJourney.billing).toContain('evidence completed in the future');
  });
});

describe('promotion journey gate: deliberate-red failures', () => {
  const cases = {
    'dispatch-only success': { auth: { source: 'dispatch' } },
    'skipped journey': {
      billing: { tests: { total: 4, passed: 3, failed: 0, skipped: 1 } },
    },
    'mocked journey': {
      billing: { mocked: true, providers: [{ name: 'stripe', mode: 'mock' }] },
    },
    'expired quarantine exclusion': {
      auth: {
        quarantinedExclusions: [{ path: 'x.spec.ts', expiresAt: '2026-09-30' }],
      },
    },
    'exit-0 placeholder (no tests executed)': {
      auth: {
        source: 'placeholder',
        tests: { total: 0, passed: 0, failed: 0, skipped: 0 },
      },
    },
    'evidence for a different SHA': {
      auth: { candidateSha: OTHER, deploymentSha: OTHER },
    },
    'failed conclusion': { billing: { conclusion: 'failure' } },
    'billing not on Stripe test mode': {
      billing: { providers: [{ name: 'stripe', mode: 'live' }] },
    },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    it(`blocks: ${name}`, () => {
      const r = run(set(mutate));
      expect(r.decision).toBe('blocked');
      expect(r.reasons.length).toBeGreaterThan(0);
    });
  }
  it('blocks when one journey has no evidence', () => {
    expect(run([good('auth')]).decision).toBe('blocked');
  });
  it('blocks an unknown range and an auth-only range without evidence', () => {
    expect(run([], range({}, { unknown: true })).decision).toBe('blocked');
    expect(run([], range({ auth: true })).decision).toBe('blocked');
  });
  it.each(['publicUi', 'proxy', 'database', 'config', 'automation'])(
    'blocks a %s range without exact-SHA journey evidence (golden path is a promotion input)',
    surface => {
      expect(run([], range({ [surface]: true })).decision).toBe('blocked');
      expect(run(set(), range({ [surface]: true })).decision).toBe('pass');
    }
  );
  it('blocks a missing or malformed range artifact', () => {
    expect(run(set(), null).decision).toBe('blocked');
  });
  it('a fresh good record next to a bad one still passes only on the good one', () => {
    const r = run([
      { ...good('auth'), source: 'dispatch' },
      good('auth'),
      good('billing'),
    ]);
    expect(r.decision).toBe('pass');
  });
});

describe('manual recovery override', () => {
  const blocked = set({ auth: { source: 'dispatch' } });
  const receipt = () =>
    createRecoveryOverride({
      candidateSha: SHA,
      approver: 'Tim White',
      reason:
        'Rollback of broken release; journey lane is red for unrelated reasons',
      issueRef: 'JOV-5937',
      now: NOW,
    });
  it('is never automatic: blocked without a receipt', () => {
    expect(run(blocked).decision).toBe('blocked');
  });
  it('blocks even a valid manual override receipt', () => {
    const r = run(blocked, range({ billing: true }), { override: receipt() });
    expect(r.decision).toBe('blocked');
    expect(r.required).toBe(true);
    expect(r.reasons.length).toBeGreaterThan(0);
  });
  it('rejects bot approvers, short reasons, other SHAs and expired receipts', () => {
    const base = { candidateSha: SHA, now: NOW, reason: 'x'.repeat(30) };
    expect(() =>
      createRecoveryOverride({ ...base, approver: 'github-actions[bot]' })
    ).toThrow();
    expect(() =>
      createRecoveryOverride({ ...base, approver: 'Tim', reason: 'short' })
    ).toThrow();
    const other = { ...receipt(), candidateSha: OTHER };
    expect(
      run(blocked, range({ billing: true }), { override: other }).decision
    ).toBe('blocked');
    const expired = { ...receipt(), expiresAt: '2026-10-21T11:00:00.000Z' };
    expect(
      run(blocked, range({ billing: true }), { override: expired }).decision
    ).toBe('blocked');
    const auto = { ...receipt(), automatic: true };
    expect(
      run(blocked, range({ billing: true }), { override: auto }).decision
    ).toBe('blocked');
  });
});

describe('validateOverride enforces the 1 hour lifetime and the clock', () => {
  const receipt = () =>
    createRecoveryOverride({
      candidateSha: SHA,
      approver: 'Tim White',
      reason:
        'Rollback of broken release; journey lane is red for other reasons',
      now: NOW,
    });
  const check = override => validateOverride(override, SHA, NOW.getTime());
  it('accepts the receipt createRecoveryOverride writes', () => {
    expect(check(receipt())).toEqual([]);
  });
  it('rejects a hand-written receipt that expires a year out', () => {
    const year = new Date(NOW.getTime() + 365 * 24 * 3600 * 1000);
    const problems = check({ ...receipt(), expiresAt: year.toISOString() });
    expect(problems).toContain('override lifetime exceeds the 1 hour limit');
  });
  it('rejects a lifetime one second over the TTL and accepts exactly the TTL', () => {
    const at = ms => new Date(NOW.getTime() + ms).toISOString();
    expect(
      check({ ...receipt(), expiresAt: at(OVERRIDE_TTL_MS + 1000) })
    ).not.toEqual([]);
    expect(check({ ...receipt(), expiresAt: at(OVERRIDE_TTL_MS) })).toEqual([]);
  });
  it('rejects a createdAt in the future beyond the 5 minute skew', () => {
    const at = ms => new Date(NOW.getTime() + ms).toISOString();
    const future = {
      ...receipt(),
      createdAt: at(24 * 3600 * 1000),
      expiresAt: at(25 * 3600 * 1000),
    };
    expect(check(future)).toContain('override created in the future');
    const skewed = {
      ...receipt(),
      createdAt: at(4 * 60 * 1000),
      expiresAt: at(4 * 60 * 1000 + OVERRIDE_TTL_MS),
    };
    expect(check(skewed)).toEqual([]);
  });
  it('rejects a receipt with no creation time', () => {
    const { createdAt, ...rest } = receipt();
    expect(check(rest)).toContain('override needs a creation time');
  });
});

describe('repairs (a)-(d) stay fixed', () => {
  it('(b) Golden Path Report never remaps a certification failure to success', () => {
    const ci = repo('.github/workflows/golden-path.yml');
    expect(ci).toContain(
      'GOLDEN_PATH_RESULT: ${{ needs.ci-golden-path.result }}'
    );
    expect(ci).not.toMatch(/certification_outcome == 'failure'[^\n]*'success'/);
  });
  it('(a) the nightly dispatch receipt is documented as non-evidence', () => {
    expect(repo('.github/workflows/golden-path-nightly.yml')).toContain(
      'dispatch receipt only'
    );
  });
  it('(c) the onboarding robot never exits 0 as a pass', () => {
    const wf = repo('.github/workflows/synthetic-monitoring.yml');
    const step = wf.slice(
      wf.indexOf('id: onboarding-robot'),
      wf.indexOf('Run Legacy OTP Signup Canary')
    );
    expect(step).not.toMatch(/^\s*exit 0\s*$/m);
    expect(step).toContain('robot_status=not_implemented');
    expect(wf).toContain(
      "steps.onboarding-robot.outputs.robot_status == 'not_implemented'"
    );
    expect(wf).not.toContain('onboarding robot, signup health');
  });
  it('(d) the auth smoke helper types once and never re-fills after load', () => {
    const src = repo('apps/web/tests/e2e/utils/production-auth-interaction.ts');
    const fn = src.slice(
      src.indexOf('export async function prepareProductionAuthEmailForm'),
      src.indexOf('export async function waitForProductionDashboardContent')
    );
    expect(fn).not.toMatch(/\.fill\(/);
    expect(fn).toContain('pressSequentially(email)');
    expect(fn.indexOf('pressSequentially')).toBeLessThan(
      fn.indexOf("waitForLoadState('load'")
    );
  });
});

const gradeScope = paths =>
  gradeReleaseRange({
    baseDeployedSha: 'a'.repeat(40),
    candidateSha: 'b'.repeat(40),
    paths,
  });

describe('auth and billing journeys block every release', () => {
  it.each([
    [['apps/web/app/(marketing)/compare/page.tsx']],
    [['apps/web/app/(marketing)/blog/page.tsx']],
    [
      [
        'apps/web/app/(marketing)/about/page.tsx',
        'apps/web/app/(marketing)/support/page.tsx',
      ],
    ],
  ])('leaf pages still need journeys: %j', paths => {
    expect(evaluatePromotion({ range: gradeScope(paths) })).toMatchObject({
      required: true,
      decision: 'blocked',
    });
  });

  it.each([
    // Ordinary names that render or build claim state: names alone can't protect these.
    'apps/web/app/(marketing)/product/ProductLanding.tsx',
    'apps/web/components/features/profile/templates/PublicProfileLayoutShell.tsx',
    'apps/web/app/[username]/page.tsx',
    'apps/web/lib/images/validate-magic-bytes.ts',
    'apps/web/app/(marketing)/start/page.tsx',
    'apps/web/app/(marketing)/waitlist/page.tsx',
    'apps/web/app/(marketing)/compare/layout.tsx',
    'apps/web/app/(marketing)/blog/SignupBanner.tsx',
    'apps/web/styles/globals.css',
    'packages/ui/src/button.tsx',
  ])('%s can reach a protected flow, so journeys stay required', path => {
    expect(evaluatePromotion({ range: gradeScope([path]) })).toMatchObject({
      required: true,
      decision: 'blocked',
    });
  });
});

const root = resolve(import.meta.dirname, '../../..');
describe('production journey admission with unreadable artifacts', () => {
  it('blocks unreadable evidence before commissioning without certifying an older pass', () => {
    const docs = [...set(), '{"truncated":'];
    const r = runJourneyGate(
      root,
      range({ auth: true }),
      docs,
      NOW,
      uncommissioned
    );
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({
      decision: 'blocked',
      required: true,
      reasons: ['unreadable journey evidence artifacts: 1'],
    });
  });
  it('blocks on unreadable evidence after commissioning', () => {
    const r = runJourneyGate(
      root,
      range({ auth: true }),
      [...set(), '{"truncated":'],
      NOW
    );
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({
      decision: 'blocked',
      required: true,
      reasons: ['unreadable journey evidence artifacts: 1'],
    });
  });
  it('still blocks on missing release identity before commissioning', () => {
    const r = runJourneyGate(root, {}, ['{"truncated":'], NOW, uncommissioned);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.out).reasons).toContain(
      'release range is not bound to an exact deployed and candidate SHA'
    );
  });
});

it('requires a green combined run on the fix itself before product acceptance', () => {
  const gate = docs =>
    runJourneyGate(root, range({ ci: true }), docs, NOW, uncommissioned);
  for (const docs of [
    [],
    set({ auth: { conclusion: 'failure' } }),
    set({ billing: { conclusion: 'failure' } }),
    set({ billing: { runId: 'other' } }),
    set().map(e => ({ ...e, candidateSha: OTHER })),
  ])
    expect(gate(docs).status).toBe(1);
  expect(gate(set()).status).toBe(0);
});
