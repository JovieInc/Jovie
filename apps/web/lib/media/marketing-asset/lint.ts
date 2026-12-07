import type { BannedAssetConfig } from './banned';
import {
  type ColorWeight,
  type LintViolation,
  runDeterministicChecks,
} from './deterministic';
import type { MarketingAssetKind } from './policy';
import { type VisionJudge, violationsFromVerdict } from './vision-judge';

export interface MarketingAssetLintInput {
  readonly bytes: Buffer;
  readonly fileName: string;
  readonly mimeType: string;
  readonly kind: MarketingAssetKind;
  readonly title?: string | null;
  readonly bannedAssets?: BannedAssetConfig;
  /** Vision judge; omit to run the deterministic checks only. */
  readonly judge?: VisionJudge;
}

export interface MarketingAssetLintResult {
  readonly ok: boolean;
  readonly violations: readonly LintViolation[];
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly color: ColorWeight | null;
  /**
   * `ran`: judge answered. `skipped`: no judge, or deterministic checks
   * already failed so the paid call was not made. `unavailable`: the judge
   * errored; the upload is not blocked on tooling failure (fails open) and
   * the caller should queue a re-check.
   */
  readonly vision: 'ran' | 'skipped' | 'unavailable';
}

/** Deterministic checks first; the vision judge only runs on a clean pass. */
export async function lintMarketingAsset(
  input: MarketingAssetLintInput
): Promise<MarketingAssetLintResult> {
  const det = await runDeterministicChecks(input);
  const base = {
    sha256: det.sha256,
    width: det.width,
    height: det.height,
    color: det.color,
  };
  if (det.violations.length > 0) {
    return {
      ok: false,
      violations: det.violations,
      vision: 'skipped',
      ...base,
    };
  }
  if (!input.judge) {
    return { ok: true, violations: [], vision: 'skipped', ...base };
  }
  try {
    const verdict = await input.judge(input.bytes);
    const violations = violationsFromVerdict(verdict);
    return { ok: violations.length === 0, violations, vision: 'ran', ...base };
  } catch {
    return { ok: true, violations: [], vision: 'unavailable', ...base };
  }
}
