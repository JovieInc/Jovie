import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProdGoldenPathCheckRun } from '@/lib/ovie/certifications/prod-golden-path-check-runs';
import type {
  ProdGoldenPathLedger,
  ProdGoldenPathReceipt,
  ProdGoldenPathStatus,
  ProdGoldenPathSurfaceRecord,
} from '@/lib/ovie/certifications/prod-golden-path-ledger';
import { EXPECTED_BROWSER_CHECKS } from '../../../../scripts/lib/prod-cert-probes.mjs';
import {
  CERTIFICATION_SPECS,
  type CertificationSpec,
  certificationSpec,
  DEFAULT_CERTIFICATION_BARS,
} from './spec';
import {
  certificationVerdict,
  effectiveBars,
  evaluateCertification,
  p95,
  ratchetCertificationBars,
  stepSuccess,
} from './verdict';

const SHA = 'a'.repeat(40);

function run(
  status: ProdGoldenPathStatus,
  i: number,
  durationMs = 1_000
): ProdGoldenPathCheckRun {
  return {
    sha: SHA,
    status,
    endedAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    durationMs,
  };
}

function runs(statuses: string, durationMs = 1_000): ProdGoldenPathCheckRun[] {
  return [...statuses].map((c, i) =>
    run(c === 'p' ? 'passed' : c === 'f' ? 'failed' : 'blocked', i, durationMs)
  );
}

const CHAT = certificationSpec('golden-path-chat') as CertificationSpec;
const LANDING = certificationSpec('golden-path-landing') as CertificationSpec;

function record(
  spec: CertificationSpec,
  windows: Record<string, ProdGoldenPathCheckRun[]>
): ProdGoldenPathSurfaceRecord {
  const latest = {
    schema: 'jovie.prod-golden-path-receipt/v1',
    surface: spec.surface,
    status: 'passed',
    sha: SHA,
    checks: [],
  } as unknown as ProdGoldenPathReceipt;
  return { latest, lastPassedSha: SHA, history: [], checkWindows: windows };
}

function green(spec: CertificationSpec, durationMs = 1_000) {
  return Object.fromEntries(
    spec.steps.map(step => [step, runs('p'.repeat(20), durationMs)])
  );
}

describe('stepSuccess', () => {
  const bars = DEFAULT_CERTIFICATION_BARS;

  it('passes 19 of 20 with the last 3 green', () => {
    expect(stepSuccess(runs('pfppppppppppppppppp' + 'p'), bars).outcome).toBe(
      'pass'
    );
  });

  it('fails a second miss inside the last 20 runs', () => {
    const result = stepSuccess(runs('pfpfpppppppppppppppp'), bars);
    expect(result).toMatchObject({ outcome: 'fail', passes: 18 });
  });

  it('resets the streak on a red latest run, even with fewer than 20 runs', () => {
    expect(stepSuccess(runs('pppf'), bars)).toMatchObject({
      outcome: 'fail',
      reason: expect.stringContaining('streak reset'),
    });
  });

  it('fails 20 runs whose last 3 are not all green', () => {
    expect(stepSuccess(runs('pppppppppppppppppfpp'), bars).outcome).toBe(
      'fail'
    );
  });

  it('only counts the last 20 runs', () => {
    expect(stepSuccess(runs('ffff' + 'p'.repeat(20)), bars).outcome).toBe(
      'pass'
    );
  });

  it('is inconclusive with fewer than 20 runs or none', () => {
    expect(stepSuccess(runs('ppp'), bars)).toMatchObject({
      outcome: 'inconclusive',
      reason: '3 of 20 runs',
    });
    expect(stepSuccess([], bars).outcome).toBe('inconclusive');
  });
});

describe('p95', () => {
  it('uses nearest rank', () => {
    expect(p95([])).toBeNull();
    expect(p95([5])).toBe(5);
    expect(p95(Array.from({ length: 20 }, (_, i) => i + 1))).toBe(19);
  });
});

describe('evaluateCertification', () => {
  it('certifies a door green on every bar', () => {
    const verdict = evaluateCertification(
      LANDING,
      record(LANDING, green(LANDING))
    );
    expect(verdict).toMatchObject({
      outcome: 'pass',
      certified: true,
      reasons: [],
    });
  });

  it('fails a step whose p95 is over budget', () => {
    const verdict = evaluateCertification(
      CHAT,
      record(CHAT, green(CHAT, 2_100))
    );
    expect(verdict.outcome).toBe('fail');
    expect(verdict.reasons).toContain('first-reply p95 2100 ms > 2000 ms');
  });

  it('ignores failed runs when measuring p95', () => {
    const windows = green(CHAT, 1_500);
    windows['first-reply'] = [
      run('failed', 0, 9_000),
      ...runs('p'.repeat(19), 1_500),
    ];
    const verdict = evaluateCertification(CHAT, record(CHAT, windows));
    expect(verdict.steps.find(s => s.step === 'first-reply')?.p95Ms).toBe(
      1_500
    );
  });

  it('never certifies on inconclusive evidence', () => {
    const windows = green(CHAT);
    windows['first-reply'] = runs('ppp');
    const verdict = evaluateCertification(CHAT, record(CHAT, windows));
    expect(verdict).toMatchObject({
      outcome: 'inconclusive',
      certified: false,
    });
    expect(verdict.reasons).toContain('first-reply: 3 of 20 runs');
  });

  it('reports bad calls as non-gating with no traffic, gating once traffic exists', () => {
    const rec = record(LANDING, green(LANDING));
    const quiet = evaluateCertification(LANDING, rec);
    expect(quiet.metrics.find(m => m.id === 'bad_calls')).toMatchObject({
      outcome: 'inconclusive',
      gating: false,
    });
    expect(quiet.certified).toBe(true);
    const noisy = evaluateCertification(LANDING, rec, {
      requests: 200,
      serverErrors: 2,
    });
    expect(noisy).toMatchObject({ outcome: 'fail', badCallRate: 0.01 });
    expect(
      evaluateCertification(LANDING, rec, { requests: 200, serverErrors: 1 })
        .certified
    ).toBe(true);
  });

  it('fails a door whose latest stranger walk is red', () => {
    const windows = green(LANDING);
    windows['stranger-homepage-signup-entry'] = [
      ...runs('p'.repeat(19)),
      run('failed', 30),
    ];
    const verdict = evaluateCertification(LANDING, record(LANDING, windows));
    expect(verdict.metrics.find(m => m.id === 'stranger')?.outcome).toBe(
      'fail'
    );
    expect(verdict.certified).toBe(false);
  });

  it('applies bars the door earned, never looser than the spec', () => {
    const rec = {
      ...record(CHAT, green(CHAT, 1_800)),
      certifiedBars: {
        p95BudgetMs: { 'first-reply': 1_700 },
        badCallRateMax: 0.01,
      },
    };
    expect(evaluateCertification(CHAT, rec).outcome).toBe('fail');
    expect(
      effectiveBars(CHAT.bars, {
        p95BudgetMs: { 'first-reply': 9_000 },
        badCallRateMax: 0.5,
      })
    ).toMatchObject({
      p95BudgetMs: { 'first-reply': 2_000 },
      badCallRateMax: 0.01,
    });
  });
});

describe('certificationVerdict', () => {
  it('is inconclusive for an unknown door, a missing ledger or a door never walked', () => {
    expect(certificationVerdict('nope', null).reasons).toEqual([
      'no certification spec',
    ]);
    expect(certificationVerdict('golden-path-chat', null)).toMatchObject({
      certified: false,
      reasons: ['certification ledger unavailable'],
    });
    const empty = { surfaces: {} } as unknown as ProdGoldenPathLedger;
    expect(certificationVerdict('golden-path-chat', empty)).toMatchObject({
      outcome: 'inconclusive',
      certified: false,
    });
  });
});

describe('ratchetCertificationBars', () => {
  it('tightens each budget toward the measured p95 and never loosens', () => {
    const verdict = evaluateCertification(
      CHAT,
      record(CHAT, green(CHAT, 1_000))
    );
    expect(ratchetCertificationBars(CHAT.bars, verdict)).toEqual({
      p95BudgetMs: { 'first-reply': 1_250 },
      badCallRateMax: 0.01,
    });
    const slow = evaluateCertification(CHAT, record(CHAT, green(CHAT, 1_900)));
    expect(ratchetCertificationBars(CHAT.bars, slow).p95BudgetMs).toEqual({
      'first-reply': 2_000,
    });
  });

  it('tightens the bad-call ceiling once traffic is measured', () => {
    const verdict = evaluateCertification(
      LANDING,
      record(LANDING, green(LANDING)),
      {
        requests: 200,
        serverErrors: 0,
      }
    );
    expect(ratchetCertificationBars(LANDING.bars, verdict).badCallRateMax).toBe(
      0.005
    );
  });
});

describe('CERTIFICATION_SPECS', () => {
  const sources = [
    'prod-cert.mjs',
    'prod-cert-probes.mjs',
    'prod-cert-truth.mjs',
  ]
    .map(f =>
      readFileSync(
        path.resolve(__dirname, '../../../../scripts/lib', f),
        'utf8'
      )
    )
    .join('\n');

  it('covers the eight golden path surfaces once each', () => {
    expect(CERTIFICATION_SPECS.map(s => s.surface)).toEqual([
      'landing',
      'signup-signin',
      'claim',
      'onboarding',
      'chat',
      'public-profile',
      'smartlink',
      'checkout',
    ]);
  });

  it('names only checks prod-cert implements and every expected browser check', () => {
    for (const spec of CERTIFICATION_SPECS) {
      const browser =
        (EXPECTED_BROWSER_CHECKS as Record<string, readonly string[]>)[
          spec.surface
        ] ?? [];
      for (const id of browser) expect(spec.steps).toContain(id);
      for (const id of [...spec.steps, ...spec.stranger]) {
        expect(browser.includes(id) || sources.includes(`'${id}'`)).toBe(true);
      }
      for (const id of [
        ...spec.stranger,
        ...Object.keys(spec.bars.p95BudgetMs),
      ]) {
        expect(spec.steps).toContain(id);
      }
    }
  });
});
