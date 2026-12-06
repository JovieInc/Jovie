import { isSurfaceCertifiedOn } from './prod-golden-path-carry';
import type {
  ProdGoldenPathReceipt,
  ProdGoldenPathSurfaceRecord,
} from './prod-golden-path-ledger';

/**
 * Per-surface runtime lifecycle state of the golden-path projection
 * (JOV-9625; JOV-14402 made it release-bound). `certified` = the surface's
 * pass belongs to the release the ledger speaks for; `expired` = its last
 * pass is for an older release, superseded with no receipt for this one;
 * `missing` = no receipt ever recorded; a failed/blocked receipt keeps its
 * own status and carries no lifecycle state. Nothing ages out with time.
 */
export type ProdGoldenPathRuntimeState =
  | 'certified'
  | 'expired'
  | 'missing'
  | 'unverified';

export function runtimeState(
  record: ProdGoldenPathSurfaceRecord | undefined,
  servedSha: string | null
): ProdGoldenPathRuntimeState | undefined {
  if (!record) return 'missing';
  // Failed/blocked receipts keep their own status and carry no lifecycle state.
  if (record.latest.status !== 'passed') return undefined;
  if (
    record.latest.sha === servedSha &&
    !isSurfaceCertifiedOn(record, servedSha)
  )
    return 'unverified';
  return isSurfaceCertifiedOn(record, servedSha) ? 'certified' : 'expired';
}

export function summarize(
  receipt: ProdGoldenPathReceipt | undefined,
  state: ProdGoldenPathRuntimeState | undefined,
  servedSha: string | null
): string {
  if (!receipt) {
    return 'state=missing; No production receipt recorded for this surface.';
  }
  const evidenceCounts =
    typeof receipt.consoleErrorCount === 'number' ||
    typeof receipt.networkErrorCount === 'number'
      ? `; consoleErrors=${receipt.consoleErrorCount ?? 'n/a'}; networkErrors=${receipt.networkErrorCount ?? 'n/a'}`
      : '';
  if (receipt.status === 'blocked') {
    return `Release proof blocked: ${receipt.blocker}${evidenceCounts}`;
  }
  const failed = receipt.checks.filter(c => c.status === 'failed');
  if (failed.length > 0) {
    return `Release proof failed: ${failed.map(c => `${c.id} in ${c.evidence?.environment ?? 'unverified'} (${c.summary})`).join('; ')}${evidenceCounts}`.slice(
      0,
      1_900
    );
  }
  if (state === 'expired') {
    return `state=expired; Last production pass on ${receipt.sha.slice(0, 8)} is for an older release than ${servedSha?.slice(0, 8) ?? 'the served build'}${evidenceCounts}`;
  }
  if (state === 'unverified') {
    return `state=unverified; Required check identity or case proof is missing for this release${evidenceCounts}`;
  }
  if (receipt.carriedFrom) {
    return `state=certified; carried forward from ${receipt.carriedFrom.sha.slice(0, 8)}: this release touches none of the step's files, routes or deps${evidenceCounts}`;
  }
  const environments = [
    ...new Set(
      receipt.checks.flatMap(c => (c.evidence ? [c.evidence.environment] : []))
    ),
  ];
  return `state=certified; ${receipt.checks.length} checks passed in ${environments.join(', ')} as ${receipt.identity}${evidenceCounts}`;
}
