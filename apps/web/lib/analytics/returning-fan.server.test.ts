import { PGlite } from '@electric-sql/pglite';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn(), track: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
vi.mock('@/lib/db', () => ({ db: { execute: mocks.execute } }));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: mocks.track }));

import {
  decideReturningFan,
  getReturningFanState,
  readReturningFanCount,
  recordReturningFan,
} from './returning-fan.server';

const NOW = Date.parse('2027-01-10T20:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);

describe('returning fan count', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([
    [0, 0, null, 'counting'],
    [199, 0, minutesAgo(600), 'counting'],
    // The 200th fan still has time to tap Listen.
    [200, 0, minutesAgo(29), 'counting'],
    [200, 190, minutesAgo(31), 'kept'],
    [200, 189, minutesAgo(31), 'ended'],
  ] as const)(
    'after %i visits with %i Listen taps it is %s: %s',
    (seen, listened, lastSeenAt, state) => {
      expect(decideReturningFan({ seen, listened, lastSeenAt }, NOW)).toBe(
        state
      );
    }
  );

  it('reads the first visits and turns them into a state', async () => {
    mocks.execute.mockResolvedValue({
      rows: [
        { seen: '200', listened: '189', last_seen_at: '2026-12-28T00:00:00Z' },
      ],
    });
    await expect(readReturningFanCount()).resolves.toEqual({
      seen: 200,
      listened: 189,
      lastSeenAt: new Date('2026-12-28T00:00:00Z'),
    });
    mocks.execute.mockResolvedValue({ rows: [] });
    await expect(getReturningFanState()).resolves.toBe('counting');
  });

  it('counts only the first 200 visits, and a Listen tap only for its own visit', async () => {
    const pg = new PGlite();
    await pg.exec(`create table server_analytics_events (
      event_name text, event_identity text unique,
      properties jsonb, occurred_at timestamptz)`);
    await pg.exec(`insert into server_analytics_events
      select 'returning_fan_alerts_seen', 'returning-fan:v' || n || ':seen',
        jsonb_build_object('visit_id', 'v' || n),
        timestamptz '2027-01-01' + n * interval '1 minute'
      from generate_series(1, 210) n`);
    // 190 of the first 200 listened, plus visits after them and a tap whose
    // visit was never seen: neither may lift the rate.
    await pg.exec(`insert into server_analytics_events
      select 'returning_fan_listened', 'returning-fan:v' || n || ':listened',
        jsonb_build_object('visit_id', 'v' || n), now()
      from generate_series(11, 211) n`);
    mocks.execute.mockImplementation((query: SQL) => {
      const { sql, params } = new PgDialect().sqlToQuery(query);
      return pg.query(sql, params);
    });
    await expect(readReturningFanCount()).resolves.toEqual({
      seen: 200,
      listened: 190,
      lastSeenAt: new Date('2027-01-01T03:20:00Z'),
    });
    await pg.close();
  });

  it('skips as before when the count cannot be read', async () => {
    mocks.execute.mockRejectedValue(new Error('offline'));
    await expect(getReturningFanState()).resolves.toBe('ended');
  });

  it('records each visit and step once', async () => {
    const visit = '3f0c6e7a-5b1d-4c2e-9a8b-0d1e2f3a4b5c';
    await recordReturningFan('listened', visit);
    expect(mocks.track).toHaveBeenCalledExactlyOnceWith(
      'returning_fan_listened',
      { visit_id: visit },
      undefined,
      { eventIdentity: `returning-fan:${visit}:listened` }
    );
  });
});
