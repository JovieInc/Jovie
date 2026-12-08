import {
  formatDurationSeconds,
  type HomeLoopLatencyRow,
} from '@/lib/home-loop/contract';
import type { StageSummary } from '@/lib/ovie/shipping-state/contract';
import {
  MEASUREMENT_UNTRUSTWORTHY_COVERAGE,
  stageSummaryTrustworthy,
} from './slo-measurement-trust';
import { stageLabel } from './stage-label';

export interface OvieStageLatency {
  readonly rows: readonly HomeLoopLatencyRow[];
  readonly otherRegressions: readonly string[];
  readonly coverage: string | null;
}

export function buildStageLatency(
  summary: StageSummary | null | undefined,
  maxRows = 5
): OvieStageLatency | null {
  if (!summary) return null;
  const stageTrusted = stageSummaryTrustworthy(
    summary.at,
    summary.collectionStatus ?? undefined
  );
  const regressed = stageTrusted
    ? new Set(summary.regressions.map(key => key.replace(/\.p(50|95)$/, '')))
    : new Set<string>();
  const rows = summary.slowestP95.slice(0, maxRows).map(row => ({
    id: row.stage,
    label: stageLabel(row.stage),
    p50: formatDurationSeconds(row.p50),
    p95: formatDurationSeconds(row.p95),
    samples: row.n,
    regressed: regressed.has(row.stage),
  }));
  const shown = new Set(rows.map(row => row.id));
  return {
    rows,
    otherRegressions: [...regressed]
      .filter(stage => !shown.has(stage))
      .map(stageLabel),
    coverage:
      summary.liveWithData !== null &&
      summary.liveWithData !== undefined &&
      summary.liveTotal !== null &&
      summary.liveTotal !== undefined
        ? `${summary.liveWithData} of ${summary.liveTotal} live stages measured`
        : summary.stagesWithData !== null && summary.stagesTotal !== null
          ? `${summary.stagesWithData} of ${summary.stagesTotal} stages measured`
          : !stageTrusted
            ? MEASUREMENT_UNTRUSTWORTHY_COVERAGE
            : null,
  };
}
