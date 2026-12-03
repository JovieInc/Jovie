import type { CertificationRecordBackend } from '@/lib/agent-os/certification-cas';
import {
  goldenPathCertificate,
  ledgerServedSha,
} from './prod-golden-path-carry';
import type { ProdGoldenPathLedger } from './prod-golden-path-ledger';
import {
  QUALITY_OUTCOME_RECEIPT_SCHEMA,
  type QualityExposureReceipt,
} from './quality-scoreboard';
import { recordQualityOutcomeReceipt } from './quality-scoreboard-ledger';

/**
 * Production lifecycle hook for JOV-7202: when post-deploy golden-path
 * evidence completes a release-bound certification, persist one exposure
 * receipt on the Summer quality scoreboard ledger.
 */

export const GOLDEN_PATH_EXPOSURE_RECEIPT_ID_PREFIX =
  'production-golden-path-exposure:' as const;

export type GoldenPathQualityExposureSkipReason =
  | 'ledger_missing'
  | 'missing_served_sha'
  | 'not_certified';

export type GoldenPathQualityExposureResult =
  | {
      readonly status: 'skipped';
      readonly reason: GoldenPathQualityExposureSkipReason;
    }
  | {
      readonly status: 'recorded' | 'replayed';
      readonly receiptId: string;
    };

export function buildGoldenPathExposureReceiptId(servedSha: string): string {
  return `${GOLDEN_PATH_EXPOSURE_RECEIPT_ID_PREFIX}${servedSha}`;
}

function latestReceiptTimingOnServedSha(
  ledger: ProdGoldenPathLedger,
  servedSha: string
): { readonly endedAt: string; readonly runUrl: string | null } | null {
  let newestEndedAt = Number.NEGATIVE_INFINITY;
  let endedAt: string | null = null;
  let runUrl: string | null = null;
  for (const record of Object.values(ledger.surfaces)) {
    const latest = record.latest;
    if (latest.sha !== servedSha) continue;
    const parsed = Date.parse(latest.endedAt);
    if (!Number.isFinite(parsed) || parsed < newestEndedAt) continue;
    newestEndedAt = parsed;
    endedAt = latest.endedAt;
    runUrl = latest.runUrl;
  }
  return endedAt ? { endedAt, runUrl } : null;
}

export function buildGoldenPathExposureReceipt(input: {
  readonly ledger: ProdGoldenPathLedger;
  readonly recordedAt: string;
}): QualityExposureReceipt | null {
  const servedSha = ledgerServedSha(input.ledger);
  if (!servedSha) return null;
  if (!goldenPathCertificate(input.ledger).certified) return null;

  const timing = latestReceiptTimingOnServedSha(input.ledger, servedSha);
  const occurredAt = timing?.endedAt ?? input.recordedAt;
  const evidenceRef = `jovie:certification:v1:prod-golden-path-ledger/${servedSha}`;
  const authorityRef =
    timing?.runUrl ??
    `jovie:certification:v1:prod-golden-path-ledger/${servedSha}`;

  return {
    schema: QUALITY_OUTCOME_RECEIPT_SCHEMA,
    id: buildGoldenPathExposureReceiptId(servedSha),
    kind: 'exposure',
    product: 'jov',
    affectedSurface: 'production-golden-path',
    occurredAt,
    authority: {
      producer: 'release_controller',
      receipt: {
        ref: authorityRef,
        observedAt: input.recordedAt,
      },
    },
    releases: 1,
    usageEvents: 0,
    evidence: {
      ref: evidenceRef,
      observedAt: occurredAt,
    },
  };
}

export async function recordGoldenPathQualityExposureIfCertified(input: {
  readonly backend: CertificationRecordBackend;
  readonly ledger: ProdGoldenPathLedger | null;
  readonly recordedAt: string;
}): Promise<GoldenPathQualityExposureResult> {
  if (!input.ledger) {
    return { status: 'skipped', reason: 'ledger_missing' };
  }
  if (!ledgerServedSha(input.ledger)) {
    return { status: 'skipped', reason: 'missing_served_sha' };
  }
  const receipt = buildGoldenPathExposureReceipt({
    ledger: input.ledger,
    recordedAt: input.recordedAt,
  });
  if (!receipt) {
    return { status: 'skipped', reason: 'not_certified' };
  }
  const result = await recordQualityOutcomeReceipt({
    backend: input.backend,
    receipt,
    recordedAt: input.recordedAt,
  });
  return { status: result.status, receiptId: receipt.id };
}
