/** Seconds; `null` means unknown, never zero. */
export type StageTiming = {
  readonly stage: string;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly n: number;
};

/** One end-to-end pipeline span over 7 days (seconds; null = unknown). */
export type PipelineTiming = {
  readonly pipeline: string;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly n: number;
  readonly regressed: boolean;
};

export type StageSummary = {
  readonly at: string;
  readonly stagesTotal: number | null;
  readonly stagesWithData: number | null;
  readonly liveTotal?: number | null;
  readonly liveWithData?: number | null;
  readonly collectionStatus?:
    | 'complete'
    | 'partial'
    | 'failed'
    | 'core-only'
    | null;
  readonly regressions: readonly string[];
  readonly slowestP95: readonly StageTiming[];
  readonly endToEnd7d?: readonly PipelineTiming[];
};
