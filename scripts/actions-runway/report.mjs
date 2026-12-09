import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/**
 * @typedef {{ source: string, start: string, end: string,
 * jobs: { id: number, started_at: string, completed_at: string }[] }} Observation
 * @typedef {{ source: string, remainingMinutes: number, resetsAt: string }} Allowance
 * @typedef {{ source: string, usdPerMinute: number }} Price
 */

/** @param {string} value @param {string} label */
function timestamp(value, label) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new Error(`Invalid timestamp: ${label}`);
  }
  return time;
}

/**
 * Model one homogeneous hosted runner class. Inputs represent completed jobs
 * from a single coverage window and explicit account-level scenario assumptions.
 * @param {{ observation: Observation, scale?: number, allowance?: Allowance, price?: Price }} input
 */
export function projectActions({ observation, scale = 1, allowance, price }) {
  const { source, start, end, jobs } = observation;
  const from = timestamp(start, 'observation.start');
  const asOf = timestamp(end, 'observation.end');
  if (!source?.trim() || asOf <= from || jobs.length === 0) {
    throw new Error(
      'A sourced, positive observation window with jobs is required'
    );
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Scale must be positive and finite');
  }
  const seen = new Set();
  let actualMinutes = 0;
  let roundedMinutes = 0;
  for (const job of jobs) {
    const started = timestamp(job.started_at, 'job.started_at');
    const completed = timestamp(job.completed_at, 'job.completed_at');
    if (
      !Number.isSafeInteger(job.id) ||
      job.id <= 0 ||
      seen.has(job.id) ||
      completed <= from ||
      completed > asOf ||
      completed <= started
    ) {
      throw new Error(`Invalid or duplicate completed job: ${job.id}`);
    }
    seen.add(job.id);
    const minutes = (completed - started) / MINUTE_MS;
    actualMinutes += minutes;
    roundedMinutes += Math.ceil(minutes);
  }

  const observedMinutesPerDay = roundedMinutes / ((asOf - from) / DAY_MS);
  const projectedMinutesPerDay = observedMinutesPerDay * scale;
  if (!Number.isFinite(projectedMinutesPerDay)) {
    throw new Error('Projected rate exceeds the numeric range');
  }

  let allowanceProjection = null;
  if (allowance) {
    const reset = timestamp(allowance.resetsAt, 'allowance.resetsAt');
    if (
      !allowance.source?.trim() ||
      !Number.isFinite(allowance.remainingMinutes) ||
      allowance.remainingMinutes < 0 ||
      reset <= asOf
    ) {
      throw new Error(
        'Allowance requires a source, remaining minutes and a future reset'
      );
    }
    const days = allowance.remainingMinutes / projectedMinutesPerDay;
    const exhaustsBeforeReset = days < (reset - asOf) / DAY_MS;
    allowanceProjection = {
      ...allowance,
      exhaustsBeforeReset,
      runwayDays: exhaustsBeforeReset ? days : null,
      exhaustsAt: exhaustsBeforeReset
        ? new Date(asOf + Math.ceil(days * DAY_MS)).toISOString()
        : null,
    };
  }

  let listCostUsdPerDay = null;
  if (price) {
    if (
      !price.source?.trim() ||
      !Number.isFinite(price.usdPerMinute) ||
      price.usdPerMinute < 0
    ) {
      throw new Error('Price requires a source and a nonnegative rate');
    }
    listCostUsdPerDay = projectedMinutesPerDay * price.usdPerMinute;
    if (!Number.isFinite(listCostUsdPerDay))
      throw new Error('Projected list cost exceeds the numeric range');
  }

  return {
    schema: 'jovie-actions-runway/v1',
    component: 'GitHub Actions',
    observation: {
      source,
      start,
      end,
      jobs: seen.size,
      actualMinutes,
      roundedMinutes,
      roundingMinutes: roundedMinutes - actualMinutes,
      roundedMinutesPerDay: observedMinutesPerDay,
    },
    projection: {
      scale,
      roundedMinutesPerDay: projectedMinutesPerDay,
      price: price ?? null,
      listCostUsdPerDay,
      allowance: allowanceProjection,
    },
    decision: 'advisory',
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    console.log(JSON.stringify(projectActions(input), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
