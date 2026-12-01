import { describe, expect, it } from 'vitest';
import {
  caseChecks,
  SHA,
} from '../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import { memoryCertificationBackend } from './fixtures';
import { goldenPathCertificate } from './prod-golden-path-carry';
import {
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  PROD_GOLDEN_PATH_SURFACE_IDS,
  type ProdGoldenPathReceipt,
  readProdGoldenPathLedger,
  recordProdGoldenPathRun,
} from './prod-golden-path-ledger';
import {
  projectQualityScoreboard,
  QUALITY_SCOREBOARD_CONTRACT,
} from './quality-scoreboard';
import { readQualityScoreboardLedger } from './quality-scoreboard-ledger';
import {
  buildGoldenPathExposureReceiptId,
  recordGoldenPathQualityExposureIfCertified,
} from './quality-scoreboard-producer';

const T = '2026-10-28T20:00:05.000Z';

function surfaceReceipt(surface: string): ProdGoldenPathReceipt {
  return {
    schema: PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
    surface: surface as ProdGoldenPathReceipt['surface'],
    status: 'passed',
    sha: SHA,
    deploymentId: 'dpl_1',
    startedAt: '2026-10-28T20:00:00.000Z',
    endedAt: T,
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/7202',
    screenIds: ['web.homepage'],
    identity: 'anonymous',
    checks: caseChecks(surface, SHA),
    blocker: null,
    issueUrl: null,
    observations: [],
  };
}

describe('recordGoldenPathQualityExposureIfCertified', () => {
  it('skips until release certification is complete', async () => {
    const backend = memoryCertificationBackend();
    const partial = await recordProdGoldenPathRun({
      backend,
      receipts: [surfaceReceipt('landing')],
    });
    expect(partial.recorded).toEqual(['landing']);

    const ledger = await readProdGoldenPathLedger(backend);
    const skipped = await recordGoldenPathQualityExposureIfCertified({
      backend,
      ledger,
      recordedAt: T,
    });
    expect(skipped).toEqual({ status: 'skipped', reason: 'not_certified' });
    expect(await readQualityScoreboardLedger(backend)).toBeNull();
  });

  it('records a durable exposure receipt when certification is complete', async () => {
    const backend = memoryCertificationBackend();
    const { readProdGoldenPathLedger } = await import(
      './prod-golden-path-ledger'
    );
    await recordProdGoldenPathRun({
      backend,
      receipts: PROD_GOLDEN_PATH_SURFACE_IDS.map(surfaceReceipt),
    });
    const ledger = await readProdGoldenPathLedger(backend);
    expect(goldenPathCertificate(ledger).certified).toBe(true);

    const first = await recordGoldenPathQualityExposureIfCertified({
      backend,
      ledger,
      recordedAt: T,
    });
    expect(first).toEqual({
      status: 'recorded',
      receiptId: buildGoldenPathExposureReceiptId(SHA),
    });

    const replay = await recordGoldenPathQualityExposureIfCertified({
      backend,
      ledger,
      recordedAt: T,
    });
    expect(replay).toEqual({
      status: 'replayed',
      receiptId: buildGoldenPathExposureReceiptId(SHA),
    });

    const qualityLedger = await readQualityScoreboardLedger(backend);
    const projection = projectQualityScoreboard({
      receipts: Object.values(qualityLedger?.receipts ?? {}),
      generatedAt: T,
      windowStart: '2026-10-01T00:00:00.000Z',
    });
    expect(projection.contract).toBe(QUALITY_SCOREBOARD_CONTRACT);
    expect(projection.source).toEqual({ status: 'connected', receiptCount: 1 });
    expect(projection.productOutcomes.normalizedRates.releases).toBe(1);
  });
});
