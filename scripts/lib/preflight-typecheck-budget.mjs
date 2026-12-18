/**
 * Preflight + agent typecheck memory budget (JOV-17105 / JOV-16988).
 *
 * Web `tsc` peaks ~5 GiB RSS per program; overlapping web + web-tests +
 * web-stories on an 8 GiB agent host is the primary OOM vector. CI keeps
 * full fan-out and parallel turbo; default agent preflight serializes heavy
 * typechecks and uses a slimmer target set unless --thorough.
 */

export const PREFLIGHT_TYPECHECK_BUDGET_SCHEMA =
  'jovie-preflight-typecheck-budget/v1';

/** Check ids scheduled by preflight-changed for package typechecks. */
export const HEAVY_TYPECHECK_ID_PREFIX = 'tsc:';

/** Targets whose typecheck command can exceed ~4 GiB RSS on a single process. */
export const HEAVY_TYPECHECK_TARGETS = new Set([
  'web',
  'web-tests',
  'web-stories',
]);

/** Observed single-process floor on web app tsconfig (GiB, informational). */
export const WEB_SINGLE_TSC_PEAK_GIB = 5.2;

/** Agent preflight must not run more than one heavy tsc at a time. */
export const MAX_HEAVY_TYPECHECK_CONCURRENCY = 1;

/**
 * @param {{ id?: string } | string} checkOrId
 * @returns {boolean}
 */
export function isHeavyTypecheckId(checkOrId) {
  const id = typeof checkOrId === 'string' ? checkOrId : checkOrId?.id;
  if (!id || !id.startsWith(HEAVY_TYPECHECK_ID_PREFIX)) return false;
  const target = id.slice(HEAVY_TYPECHECK_ID_PREFIX.length);
  return HEAVY_TYPECHECK_TARGETS.has(target);
}

/**
 * @param {number} phase
 * @param {{ id?: string }[]} checksInPhase
 * @param {number} defaultConcurrency
 * @returns {number}
 */
export function resolvePreflightPhaseConcurrency(
  phase,
  checksInPhase,
  defaultConcurrency
) {
  if (phase !== 2) return defaultConcurrency;
  if (!checksInPhase?.some(isHeavyTypecheckId)) return defaultConcurrency;
  return Math.min(defaultConcurrency, MAX_HEAVY_TYPECHECK_CONCURRENCY);
}

/**
 * Validates that a simulated schedule never overlaps heavy typechecks beyond
 * the budget. Each check runs for `durationMs` starting at `startMs`.
 *
 * @param {{ id: string, startMs: number, durationMs: number }[]} intervals
 * @param {number} [maxConcurrent]
 */
export function assertHeavyTypecheckSchedule(
  intervals,
  maxConcurrent = MAX_HEAVY_TYPECHECK_CONCURRENCY
) {
  const heavy = intervals.filter(i => isHeavyTypecheckId(i.id));
  if (!heavy.length) return;

  const events = [];
  for (const { id, startMs, durationMs } of heavy) {
    events.push({ t: startMs, delta: 1, id });
    events.push({ t: startMs + durationMs, delta: -1, id });
  }
  events.sort((a, b) => a.t - b.t || a.delta - b.delta);

  let running = 0;
  for (const e of events) {
    running += e.delta;
    if (running > maxConcurrent) {
      throw new Error(
        `heavy typecheck concurrency ${running} exceeds budget ${maxConcurrent} at t=${e.t}ms (schema ${PREFLIGHT_TYPECHECK_BUDGET_SCHEMA})`
      );
    }
  }
}
