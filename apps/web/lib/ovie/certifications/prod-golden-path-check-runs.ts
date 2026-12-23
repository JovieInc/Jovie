import type {
  ProdGoldenPathReceipt,
  ProdGoldenPathStatus,
} from './prod-golden-path-ledger';

/**
 * Per-check rolling window (JOV-17789). Each exercised check keeps its last
 * {@link CHECK_WINDOW_LIMIT} runs with timings, so certification can compute
 * success rate, streak and p95 per step. A carried receipt repeats the checks
 * of the walk that certified it, so a run is keyed by the check's own
 * `endedAt` and is never counted twice. Receipts may arrive out of order
 * (parallel walks); the window stays sorted oldest first.
 */

export const CHECK_WINDOW_LIMIT = 20;

/** Marker check a carried receipt adds; it is not an exercised step. */
const CARRIED_CHECK_ID = 'carried-forward';

export interface ProdGoldenPathCheckRun {
  readonly sha: string;
  readonly status: ProdGoldenPathStatus;
  readonly endedAt: string;
  readonly durationMs: number;
}

export type ProdGoldenPathCheckWindows = Readonly<
  Record<string, readonly ProdGoldenPathCheckRun[]>
>;

function runsFrom(
  receipt: ProdGoldenPathReceipt
): [string, ProdGoldenPathCheckRun][] {
  const runs: [string, ProdGoldenPathCheckRun][] = [];
  for (const check of receipt.checks) {
    if (check.status === 'skipped' || check.id === CARRIED_CHECK_ID) continue;
    const durationMs = Date.parse(check.endedAt) - Date.parse(check.startedAt);
    runs.push([
      check.id,
      {
        sha: receipt.carriedFrom?.sha ?? receipt.sha,
        status: check.status,
        endedAt: check.endedAt,
        durationMs: Math.max(0, durationMs),
      },
    ]);
  }
  return runs;
}

/** Fold one receipt's exercised checks into the windows. Pure. */
export function nextCheckWindows(
  existing: ProdGoldenPathCheckWindows | undefined,
  receipt: ProdGoldenPathReceipt
): ProdGoldenPathCheckWindows {
  const next: Record<string, readonly ProdGoldenPathCheckRun[]> = {
    ...existing,
  };
  for (const [id, run] of runsFrom(receipt)) {
    const window = next[id] ?? [];
    if (window.some(prior => prior.endedAt === run.endedAt)) continue;
    next[id] = [...window, run]
      .sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt))
      .slice(-CHECK_WINDOW_LIMIT);
  }
  return next;
}

function isCheckRun(value: unknown): value is ProdGoldenPathCheckRun {
  if (typeof value !== 'object' || value === null) return false;
  const run = value as Record<string, unknown>;
  return (
    typeof run.sha === 'string' &&
    (run.status === 'passed' ||
      run.status === 'failed' ||
      run.status === 'blocked') &&
    typeof run.endedAt === 'string' &&
    !Number.isNaN(Date.parse(run.endedAt)) &&
    typeof run.durationMs === 'number' &&
    Number.isFinite(run.durationMs) &&
    run.durationMs >= 0
  );
}

export function isProdGoldenPathCheckWindows(
  value: unknown
): value is ProdGoldenPathCheckWindows {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(
    runs =>
      Array.isArray(runs) &&
      runs.length <= CHECK_WINDOW_LIMIT &&
      runs.every(isCheckRun)
  );
}

/**
 * Windows for a surface record. Records written before JOV-17789 have none,
 * so their latest receipt seeds one run per check: a single run is honest
 * evidence and reads as an incomplete window, never a certification.
 */
export function surfaceCheckWindows(record: {
  readonly latest: ProdGoldenPathReceipt;
  readonly checkWindows?: ProdGoldenPathCheckWindows | null;
}): ProdGoldenPathCheckWindows {
  return record.checkWindows ?? nextCheckWindows(undefined, record.latest);
}
