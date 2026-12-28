#!/usr/bin/env node
// api-budget: sentry-api 24/hr - six reads per quarter-hour tick
/**
 * Alarm for a runaway whose every call succeeds (JOV-17907). The cost anomaly
 * gate counts Sentry errors, so a healthy-looking loop or a flood of page
 * visits was first noticed by the team spend cap, which pauses production.
 *
 * Counts sampled production requests for the last hour and for the same hour
 * in the four prior weeks. Alert only: it never changes production.
 *
 * Usage: SENTRY_AUTH_TOKEN=... node scripts/request-volume.mjs
 * Writes status, count, usual and reason to GITHUB_OUTPUT when it is set. An
 * unreadable, partial or malformed series exits 1 and is never read as zero.
 */
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createApiClient } from '../packages/api-client/client.ts';
import { providerSpec } from '../packages/api-client/contract.ts';
import { hashCredential } from '../packages/api-client/store.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WEEK = 7 * 24 * HOUR;
const QUERY = { dataset: 'spans', query: 'is_transaction:true' };
/** Sentry project jovie-web. */
const JOVIE_WEB_PROJECT = '4510479236792320';

/**
 * Sampled requests in one hour. Sentry keeps about 1 in 10, so 10,000 is about
 * 100,000 real requests. The busiest hour in the four weeks to 2026-12-27 was
 * 7,516. Retune all three if the trace sample rate changes.
 */
export const LIMITS = Object.freeze({
  ceiling: 10_000,
  multiplier: 8,
  minimum: 2_000,
});

/**
 * Sum a complete zero-filled minute series over [start, end). Sentry may add
 * one bucket exactly at `end`; it belongs to the next window.
 * @param {any} body
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
export function countSeries(body, start, end) {
  const series = body?.timeSeries;
  const values =
    Array.isArray(series) && series.length === 1 ? series[0]?.values : null;
  const window = Array.isArray(values)
    ? values.filter(bucket => bucket?.timestamp !== end)
    : [];
  const complete =
    window.length === (end - start) / MINUTE &&
    window.every(
      (bucket, index) =>
        bucket?.timestamp === start + index * MINUTE &&
        Number.isInteger(bucket.value) &&
        bucket.value >= 0
    );
  if (!complete) throw new Error('Sentry minute series is incomplete');
  return window.reduce((total, bucket) => total + bucket.value, 0);
}

/**
 * @param {number} count
 * @param {number} usual
 * @returns {string | null} why this hour is an anomaly, or null
 */
export function anomalyReason(count, usual, limits = LIMITS) {
  if (count > limits.ceiling) {
    return `${count} sampled requests in an hour, over the limit of ${limits.ceiling}`;
  }
  if (count > limits.minimum && count > usual * limits.multiplier) {
    return `${count} sampled requests in an hour, usually ${usual}`;
  }
  return null;
}

/**
 * @param {{ token: string, now?: number, fetchImpl?: typeof fetch, store?: any }} input
 */
export async function readRequestVolume({ token, now, fetchImpl, store }) {
  const client = createApiClient({
    provider: 'sentry',
    credential: hashCredential('sentry', token),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    ...(store ? { store } : {}),
  });
  const end = Math.floor((now ?? Date.now()) / MINUTE) * MINUTE;
  /**
   * @param {string} path
   * @param {number} from
   * @param {number} to
   * @param {[string, string][]} extra
   */
  const read = async (path, from, to, extra) => {
    const params = new URLSearchParams([
      ['project', JOVIE_WEB_PROJECT],
      ...Object.entries(QUERY),
      ['start', new Date(from).toISOString().slice(0, 19)],
      ['end', new Date(to).toISOString().slice(0, 19)],
      ...extra,
    ]);
    const response = await client.request({
      url: `https://${providerSpec('sentry').hosts[0]}/api/0/organizations/jovie/${path}/?${params}`,
      headers: { authorization: `Bearer ${token}` },
      priority: 'default',
    });
    if (response.status !== 200) {
      throw new Error(`Sentry ${path} answered HTTP ${response.status}`);
    }
    return response.json();
  };
  /** @param {number} weeksAgo */
  const hour = async weeksAgo => {
    const to = end - weeksAgo * WEEK;
    const body = await read('events-timeseries', to - HOUR, to, [
      ['yAxis', 'count()'],
      ['interval', '1m'],
      // Without this Sentry scales the sample up to an estimate.
      ['disableAggregateExtrapolation', '1'],
    ]);
    return countSeries(body, to - HOUR, to);
  };
  const [count, ...prior] = await Promise.all([0, 1, 2, 3, 4].map(hour));
  const usual = Math.round(prior.reduce((a, b) => a + b, 0) / prior.length);
  const reason = anomalyReason(count, usual);
  if (!reason) return { status: 'normal', count, usual, reason: '' };

  // Names what to stop. The alarm goes out even when this read fails.
  const routes = await read('events', end - HOUR, end, [
    ['field', 'transaction'],
    ['field', 'count()'],
    ['sort', '-count()'],
    ['per_page', '3'],
  ])
    .then(body =>
      /** @type {any} */ (body).data
        .map((/** @type {any} */ row) =>
          String(row.transaction)
            .replaceAll(/[^\w /.:[\]()-]/g, '')
            .slice(0, 80)
        )
        .join(', ')
    )
    .catch(() => '');
  return {
    status: 'anomaly',
    count,
    usual,
    reason: `${reason}. Top routes: ${routes || 'unknown'}`,
  };
}

async function main() {
  const token = process.env.SENTRY_AUTH_TOKEN;
  if (!token) throw new Error('SENTRY_AUTH_TOKEN is not set');
  const result = await readRequestVolume({ token });
  console.log(JSON.stringify(result));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(result)
        .map(([key, value]) => `${key}=${value}\n`)
        .join('')
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
