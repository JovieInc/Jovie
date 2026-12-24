import { describe, expect, it } from 'vitest';
import type { CertificationRecordBackend } from '@/lib/agent-os/certification-cas';
import { caseChecks } from '../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import {
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  type ProdGoldenPathReceipt,
  readProdGoldenPathLedger,
  recordProdGoldenPathRun,
} from './prod-golden-path-ledger';

function memoryBackend(): CertificationRecordBackend {
  const store = new Map<string, string>();
  return {
    get: async key => store.get(key) ?? null,
    setIfAbsent: async (key, value) => {
      if (store.has(key)) return false;
      store.set(key, String(value));
      return true;
    },
    compareAndSet: async (key, expected, next) => {
      if (store.get(key) !== expected) return false;
      store.set(key, next);
      return true;
    },
  };
}

const SHA = 'c'.repeat(40);

function receipt(
  overrides: Partial<ProdGoldenPathReceipt> = {}
): ProdGoldenPathReceipt {
  return {
    schema: PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
    surface: 'landing',
    status: 'passed',
    sha: SHA,
    deploymentId: 'dpl_1',
    startedAt: '2026-10-28T20:00:00.000Z',
    endedAt: '2026-10-28T20:00:05.000Z',
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    screenIds: ['web.homepage'],
    identity: 'anonymous',
    checks: caseChecks(
      overrides.surface ?? 'landing',
      overrides.carriedFrom?.sha ?? overrides.sha ?? SHA
    ) as ProdGoldenPathReceipt['checks'],
    blocker: null,
    issueUrl: null,
    observations: [],
    ...overrides,
  };
}

describe('prod golden-path ledger check runs (JOV-17789)', () => {
  it('counts an older parallel walk as a check run without replacing latest', async () => {
    const backend = memoryBackend();
    const late = receipt({
      startedAt: '2026-10-28T21:00:00.000Z',
      endedAt: '2026-10-28T21:00:05.000Z',
    });
    const walked = {
      ...late,
      checks: late.checks.map(c => ({
        ...c,
        startedAt: '2026-10-28T21:00:00.000Z',
        endedAt: '2026-10-28T21:00:01.000Z',
      })),
    };
    await recordProdGoldenPathRun({ backend, receipts: [walked] });
    const parallel = await recordProdGoldenPathRun({
      backend,
      receipts: [receipt()],
    });
    expect(parallel).toEqual({ recorded: [], stale: ['landing'] });
    const ledger = await readProdGoldenPathLedger(backend);
    expect(ledger?.surfaces.landing.latest.endedAt).toBe(late.endedAt);
    expect(
      ledger?.surfaces.landing.checkWindows?.['landing-proof']
    ).toHaveLength(2);
  });

  it('ratchets the bars of a door once it certifies (JOV-17789)', async () => {
    const backend = memoryBackend();
    const proof = caseChecks(
      'chat',
      SHA
    )[0] as ProdGoldenPathReceipt['checks'][number];
    for (let i = 0; i < 20; i++) {
      const start = Date.UTC(2026, 10, 1, i);
      const iso = (ms: number) => new Date(start + ms).toISOString();
      const step = (id: string, ms: number) => ({
        ...proof,
        id,
        startedAt: iso(0),
        endedAt: iso(ms),
      });
      await recordProdGoldenPathRun({
        backend,
        recordedAt: '2026-12-01T00:00:00.000Z',
        receipts: [
          receipt({
            surface: 'chat',
            screenIds: ['web.chat'],
            identity: 'creator-ready',
            startedAt: iso(0),
            endedAt: iso(2_000),
            checks: [
              ...(caseChecks('chat', SHA) as ProdGoldenPathReceipt['checks']),
              step('composer-ready', 500),
              step('first-reply', 1_000),
            ],
          }),
        ],
      });
      const bars = (await readProdGoldenPathLedger(backend))?.surfaces.chat
        .certifiedBars;
      expect(bars ?? null).toEqual(
        i < 19
          ? null
          : { p95BudgetMs: { 'first-reply': 1_250 }, badCallRateMax: 0.01 }
      );
    }
  });
});
