import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { recordTrialConversion } from '@/lib/billing/subscription-conversion.server';
import { reconcileTrialAnalytics } from '@/lib/billing/trial-analytics.server';

let postgres: PGlite;
let database: ReturnType<typeof drizzle>;

const trackServerEvent = vi.hoisted(() => vi.fn());

vi.mock('@/lib/analytics/data-retention', () => ({
  getRetentionCutoffDate: () => new Date('2026-10-01T00:00:00Z'),
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent }));
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (action: (tx: typeof database) => Promise<unknown>) =>
    action(database),
}));
vi.mock('@/lib/db/schema/auth', async () => {
  const { pgTable, timestamp, uuid } = await import('drizzle-orm/pg-core');
  return {
    users: pgTable('users', {
      id: uuid('id').primaryKey(),
      deletedAt: timestamp('deleted_at'),
      trialStartedAt: timestamp('trial_started_at'),
      trialEndsAt: timestamp('trial_ends_at'),
      trialConvertedAt: timestamp('trial_converted_at'),
    }),
  };
});

const TRIAL_USER = '00000000-0000-4000-a000-000000000001';
const OTHER_USER = '00000000-0000-4000-a000-000000000002';
const START = new Date('2026-11-10T12:00:00Z');
const END = new Date('2026-11-24T12:00:00Z');
const OBSERVED = new Date('2026-11-29T00:00:00Z');
const LIVE_PAYMENT = { livemode: true, amount_paid: 1200 };

async function putTrial(userId: string, plan = 'trial') {
  await postgres.query(
    'INSERT INTO users (id, trial_started_at, trial_ends_at, plan) VALUES ($1,$2,$3,$4)',
    [userId, START.toISOString(), END.toISOString(), plan]
  );
}

describe('reverse trial analytics receipts', () => {
  beforeAll(async () => {
    postgres = new PGlite();
    database = drizzle(postgres);
    await postgres.exec(`
      CREATE TABLE users (
        id uuid PRIMARY KEY, trial_started_at timestamp, trial_ends_at timestamp,
        trial_converted_at timestamp, plan text, deleted_at timestamp
      );
      CREATE TABLE server_analytics_events (event_identity text PRIMARY KEY);
    `);
  });

  afterAll(async () => {
    await postgres.close();
  });

  beforeEach(async () => {
    await postgres.exec('TRUNCATE users, server_analytics_events');
    trackServerEvent.mockReset();
    trackServerEvent.mockImplementation(
      async (_event, _properties, _distinctId, options) => {
        await postgres.query(
          'INSERT INTO server_analytics_events VALUES ($1) ON CONFLICT DO NOTHING',
          [options.eventIdentity]
        );
        return { ok: true };
      }
    );
  });

  it('delivers start, unpaid expiry, and one paid conversion using business time and a pseudonymous trial key', async () => {
    await putTrial(TRIAL_USER);
    await putTrial(OTHER_USER, 'pro');
    const paidAt = new Date('2026-11-14T16:00:00Z');
    await recordTrialConversion(
      OTHER_USER,
      {
        ...LIVE_PAYMENT,
        status_transitions: { paid_at: paidAt.getTime() / 1000 },
      },
      OBSERVED
    );
    await recordTrialConversion(
      OTHER_USER,
      LIVE_PAYMENT,
      new Date('2026-11-15T16:00:00Z')
    );

    expect(await reconcileTrialAnalytics(OBSERVED)).toEqual({
      delivered: 4,
      batchLimitReached: false,
    });
    expect(trackServerEvent.mock.calls.map(([event]) => event)).toEqual([
      'trial_started',
      'trial_started',
      'trial_converted',
      'trial_expired',
    ]);

    const [, convertedProperties, distinctId, convertedOptions] =
      trackServerEvent.mock.calls[2];
    const startedWithSameKey = trackServerEvent.mock.calls
      .slice(0, 2)
      .some(
        ([, properties]) => properties.trial_id === convertedProperties.trial_id
      );
    expect(startedWithSameKey).toBe(true);
    expect(convertedProperties).toEqual({
      trial_id: expect.stringMatching(/^[\da-f]{64}$/),
    });
    expect(distinctId).toBeUndefined();
    expect(convertedOptions).toEqual({
      eventIdentity: `trial_converted:${convertedProperties.trial_id}`,
      occurredAt: paidAt,
    });
    expect(await reconcileTrialAnalytics(OBSERVED)).toMatchObject({
      delivered: 0,
    });
  });

  it('ignores sandbox invoices, zero payments, and a payment exactly at expiry', async () => {
    await putTrial(TRIAL_USER);
    await recordTrialConversion(
      TRIAL_USER,
      { livemode: false, amount_paid: 1200 },
      START
    );
    await recordTrialConversion(
      TRIAL_USER,
      { livemode: true, amount_paid: 0 },
      START
    );
    await recordTrialConversion(TRIAL_USER, LIVE_PAYMENT, END);
    await reconcileTrialAnalytics(OBSERVED);
    expect(trackServerEvent.mock.calls.map(([event]) => event)).toEqual([
      'trial_started',
      'trial_expired',
    ]);
  });

  it('delays expiry for the delivery interval and retries a failed analytics delivery', async () => {
    await putTrial(TRIAL_USER);
    trackServerEvent.mockResolvedValueOnce({
      ok: false,
      error: 'persistence_failed',
    });
    await expect(reconcileTrialAnalytics(END)).rejects.toThrow(
      'trial_analytics_delivery_failed:persistence_failed'
    );
    expect(await reconcileTrialAnalytics(END)).toMatchObject({ delivered: 1 });
    expect(trackServerEvent.mock.calls.map(([event]) => event)).toEqual([
      'trial_started',
      'trial_started',
    ]);
    await reconcileTrialAnalytics(OBSERVED);
    expect(trackServerEvent.mock.calls[2][0]).toBe('trial_expired');
  });

  it('keeps the earliest eligible payment and makes no expiry claim for a historical paid account without a conversion timestamp', async () => {
    await putTrial(TRIAL_USER, 'pro');
    await putTrial(OTHER_USER, 'pro');
    await recordTrialConversion(
      TRIAL_USER,
      LIVE_PAYMENT,
      new Date('2026-11-16T00:00:00Z')
    );
    await recordTrialConversion(
      TRIAL_USER,
      LIVE_PAYMENT,
      new Date('2026-11-15T00:00:00Z')
    );
    await reconcileTrialAnalytics(OBSERVED);
    expect(trackServerEvent.mock.calls.map(([event]) => event)).toEqual([
      'trial_started',
      'trial_started',
      'trial_converted',
    ]);
    expect(trackServerEvent.mock.calls[2][3].occurredAt).toEqual(
      new Date('2026-11-15T00:00:00Z')
    );
  });

  it('drains a bounded backlog without re-emitting already delivered rows', async () => {
    await postgres.exec(`
      INSERT INTO users (id, trial_started_at, trial_ends_at, plan)
      SELECT gen_random_uuid(), '2026-11-25', '2026-12-09', 'trial'
      FROM generate_series(1, 55);
    `);
    expect(await reconcileTrialAnalytics(OBSERVED)).toEqual({
      delivered: 50,
      batchLimitReached: true,
    });
    expect(await reconcileTrialAnalytics(OBSERVED)).toEqual({
      delivered: 5,
      batchLimitReached: false,
    });
    expect(trackServerEvent).toHaveBeenCalledTimes(55);
  });
});
