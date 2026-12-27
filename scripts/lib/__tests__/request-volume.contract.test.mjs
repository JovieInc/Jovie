import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../packages/api-client/store.ts';
import {
  anomalyReason,
  countSeries,
  LIMITS,
  readRequestVolume,
} from '../../request-volume.mjs';

const NOW = Date.parse('2026-12-27T18:00:30Z');
const END = Date.parse('2026-12-27T18:00:00Z');
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

/**
 * @param {number} start
 * @param {number} end
 * @param {number} total
 */
function series(start, end, total) {
  const minutes = (end - start) / 60_000;
  return {
    timeSeries: [
      {
        values: Array.from({ length: minutes + 1 }, (_, i) => ({
          timestamp: start + i * 60_000,
          value: i === 0 ? total : i === minutes ? 999_999 : 0,
        })),
      },
    ],
  };
}

/**
 * Serve the current hour and the four prior weeks, as Sentry would.
 * @param {number[]} counts
 * @param {{ data: any[] } | null} [routes]
 */
function sentry(counts, routes = null) {
  /** @type {URL[]} */
  const urls = [];
  const fetchImpl = /** @type {typeof fetch} */ (
    async input => {
      const url = new URL(String(input));
      urls.push(url);
      if (url.pathname.endsWith('/events/')) {
        return Response.json(routes ?? {}, { status: routes ? 200 : 400 });
      }
      const start = Date.parse(`${url.searchParams.get('start')}Z`);
      const end = Date.parse(`${url.searchParams.get('end')}Z`);
      return Response.json(
        series(start, end, counts[Math.round((END - end) / WEEK)])
      );
    }
  );
  return {
    urls,
    read: () =>
      readRequestVolume({
        token: 'fixture-only',
        now: NOW,
        fetchImpl,
        store: new MemoryLedgerStore(),
      }),
  };
}

describe('request volume alarm', () => {
  it('compares this hour with the same hour in the four prior weeks', async () => {
    const api = sentry([1980, 1869, 1900, 1700, 2000]);
    await expect(api.read()).resolves.toEqual({
      status: 'normal',
      count: 1980,
      usual: 1867,
      reason: '',
    });
    expect(api.urls).toHaveLength(5);
    for (const url of api.urls) {
      expect(url.host).toBe('sentry.io');
      expect(url.searchParams.get('dataset')).toBe('spans');
      expect(url.searchParams.get('query')).toBe('is_transaction:true');
      expect(url.searchParams.get('disableAggregateExtrapolation')).toBe('1');
    }
  });

  it('alerts on a flood of successful requests and names the top routes', async () => {
    const api = sentry([12_000, 9_000, 9_000, 9_000, 9_000], {
      data: [
        { transaction: 'GET /[username]' },
        { transaction: 'POST /api/px\n`$(id)`' },
      ],
    });
    await expect(api.read()).resolves.toMatchObject({
      status: 'anomaly',
      reason:
        '12000 sampled requests in an hour, over the limit of 10000. Top routes: GET /[username], POST /api/px(id)',
    });
  });

  it('still alerts when the top routes cannot be read', async () => {
    const result = await sentry([12_000, 0, 0, 0, 0]).read();
    expect(result.status).toBe('anomaly');
    expect(result.reason).toContain('Top routes: unknown');
  });

  it.each([
    ['the busiest hour on record, in a usually busy hour', 7516, 1000, false],
    ['little traffic against a quiet baseline', 1900, 10, false],
    ['a loop in a usually quiet hour', 7424, 110, true],
    ['the ceiling, whatever is usual', 10_001, 9_000, true],
  ])('judges %s', (_name, count, usual, anomaly) => {
    expect(Boolean(anomalyReason(count, usual))).toBe(anomaly);
  });

  it.each([
    ['an empty body', {}],
    ['no series', { timeSeries: [] }],
    [
      'a missing minute',
      (() => {
        const body = series(END - HOUR, END, 5);
        body.timeSeries[0].values.splice(3, 1);
        return body;
      })(),
    ],
  ])('refuses to read %s as zero', (_name, body) => {
    expect(() => countSeries(body, END - HOUR, END)).toThrow('incomplete');
  });

  it('runs on the gate clock, beside the error alarm, and can only alert', () => {
    const workflow = /** @type {any} */ (
      load(
        readFileSync(
          resolve(
            import.meta.dirname,
            '../../../.github/workflows/cost-anomaly-gate.yml'
          ),
          'utf8'
        )
      )
    );
    const job = workflow.jobs['request-volume'];
    expect(job.needs).toBeUndefined();
    expect(job.if).toBeUndefined();
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(JSON.stringify(job)).not.toContain('VERCEL');
    expect(LIMITS.ceiling).toBeGreaterThan(7516);
  });
});
