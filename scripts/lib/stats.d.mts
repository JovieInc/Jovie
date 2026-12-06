/** Nearest-rank percentile; null when the sample has no finite value. */
export function percentile(
  values: Iterable<number> | null | undefined,
  p: number
): number | null;

export function summarize(values: Iterable<number> | null | undefined): {
  readonly n: number;
  readonly p50: number | null;
  readonly p95: number | null;
};
