import { recordProductionWalk } from './golden-path-streak';
import { nextLastPassed } from './prod-golden-path-carry';
import type {
  ProdGoldenPathLedger,
  ProdGoldenPathReceipt,
  ProdGoldenPathSurfaceId,
  ProdGoldenPathSurfaceRecord,
} from './prod-golden-path-ledger';

const HISTORY_LIMIT = 20;

export function applyProductionReceipts(
  ledger: ProdGoldenPathLedger,
  receipts: readonly ProdGoldenPathReceipt[],
  recordedAt: string
) {
  const surfaces: Record<string, ProdGoldenPathSurfaceRecord> = {
    ...ledger.surfaces,
  };
  const recorded: ProdGoldenPathSurfaceId[] = [];
  const stale: ProdGoldenPathSurfaceId[] = [];
  for (const receipt of receipts) {
    const existing = surfaces[receipt.surface];
    if (
      existing &&
      Date.parse(receipt.endedAt) <= Date.parse(existing.latest.endedAt)
    ) {
      stale.push(receipt.surface);
      continue;
    }
    surfaces[receipt.surface] = {
      latest: receipt,
      lastPassedSha:
        receipt.status === 'passed'
          ? receipt.sha
          : (existing?.lastPassedSha ?? null),
      lastPassed: nextLastPassed(existing, receipt),
      history: [
        ...(existing?.history ?? []),
        {
          sha: receipt.sha,
          status: receipt.status,
          endedAt: receipt.endedAt,
        },
      ].slice(-HISTORY_LIMIT),
    };
    recorded.push(receipt.surface);
  }
  const streaks = recordProductionWalk(ledger.streaks, receipts);
  if (recorded.length === 0) {
    return { ledger: { ...ledger, streaks }, result: { recorded, stale } };
  }
  return {
    ledger: { ...ledger, surfaces, streaks, updatedAt: recordedAt },
    result: { recorded, stale },
  };
}
