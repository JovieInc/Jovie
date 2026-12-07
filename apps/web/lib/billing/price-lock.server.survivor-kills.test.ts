/**
 * C(pay) mutation survivor kills for price-lock.server.ts.
 * Separate from the main suite so size-500 growth stays bounded (≤8 vi.mock).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const hoisted = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  selectFields: [] as Array<Record<string, unknown> | undefined>,
  whereArgs: [] as unknown[],
  returningFields: [] as Array<Record<string, unknown> | undefined>,
  subscriber: null as {
    subscriptionId: string | null;
    priceId: string | null;
  } | null,
  inserted: [] as Record<string, unknown>[],
  captureError: vi.fn().mockResolvedValue(undefined),
  loggerWarn: vi.fn(),
  mapping: vi.fn(),
  priceIds: {
    artistVisibilityProMonthly: 'price_12' as string | undefined,
    proAnnual: 'price_annual' as string | undefined,
    proYearly: undefined as string | undefined,
  },
}));

function makeClient() {
  const chain = (result: () => unknown[]) => {
    const node: Record<string, unknown> = {};
    for (const key of ['from', 'leftJoin', 'orderBy']) {
      node[key] = () => node;
    }
    node.where = (...args: unknown[]) => {
      hoisted.whereArgs.push(args);
      return node;
    };
    node.limit = () => Promise.resolve(result());
    node.then = (resolve: (v: unknown) => void) => resolve(result());
    return node;
  };
  return {
    select: (fields?: Record<string, unknown>) => {
      hoisted.selectFields.push(fields);
      return chain(() =>
        fields && 'subscriptionId' in fields
          ? hoisted.subscriber
            ? [hoisted.subscriber]
            : []
          : (hoisted.selectQueue.shift() ?? [])
      );
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        hoisted.inserted.push(v);
        const done = {
          onConflictDoNothing: () => done,
          returning: (fields?: Record<string, unknown>) => {
            hoisted.returningFields.push(fields);
            // Empty returning({}) must not count as a created lock.
            if (!fields || Object.keys(fields).length === 0) {
              return Promise.resolve([]);
            }
            return Promise.resolve([{ id: 'lock_row' }]);
          },
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
        return done;
      },
    }),
  };
}

vi.mock('@/lib/db', () => ({ db: makeClient() }));
vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureError,
}));
vi.mock('@/lib/stripe/price-ids', () => ({
  getStripePriceIds: () => ({ ...hoisted.priceIds }),
}));
vi.mock('@/lib/stripe/config', () => ({
  getPriceMappingDetails: hoisted.mapping,
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: hoisted.loggerWarn,
    info: vi.fn(),
    error: vi.fn(),
  },
}));

const {
  backfillSubscriberPriceLocks,
  ensurePriceLockForUser,
  ensurePriceLockForUserSafely,
  getListStripePriceIds,
} = await import('./price-lock.server');

function collectSqlTokens(value: unknown, depth = 0): string[] {
  if (value == null || depth > 8) return [];
  if (typeof value !== 'object') return [String(value)];
  if (Array.isArray(value)) {
    return value.flatMap(item => collectSqlTokens(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  const tokens: string[] = [];
  if (typeof obj.name === 'string') tokens.push(`name:${obj.name}`);
  if (Array.isArray(obj.value)) tokens.push(...obj.value.map(String));
  if (Array.isArray(obj.queryChunks)) {
    for (const chunk of obj.queryChunks) {
      tokens.push(...collectSqlTokens(chunk, depth + 1));
    }
  }
  return tokens;
}

const LIST_ROW = {
  id: 'lock_1',
  userId: 'user_1',
  plan: 'pro',
  priceVersionId: 'pro-2026-10-20-m12',
  currency: 'usd',
  monthlyAmountCents: 1200,
  yearlyAmountCents: null,
  stripePriceIdMonthly: 'price_12',
  stripePriceIdYearly: null,
  source: 'checkout',
  lockedAt: new Date('2026-10-29T00:00:00.000Z'),
  reconcileStatus: null,
  reconciledAt: null,
  createdAt: new Date('2026-10-29T00:00:00.000Z'),
};

beforeEach(() => {
  hoisted.selectQueue.length = 0;
  hoisted.selectFields.length = 0;
  hoisted.whereArgs.length = 0;
  hoisted.returningFields.length = 0;
  hoisted.inserted.length = 0;
  hoisted.subscriber = null;
  hoisted.captureError.mockClear();
  hoisted.loggerWarn.mockClear();
  hoisted.mapping.mockReset();
  hoisted.priceIds.artistVisibilityProMonthly = 'price_12';
  hoisted.priceIds.proAnnual = 'price_annual';
  hoisted.priceIds.proYearly = undefined;
});

describe('getListStripePriceIds survivor kills', () => {
  it('prefers proAnnual, falls back to proYearly, else null', () => {
    expect(getListStripePriceIds()).toEqual({
      monthly: 'price_12',
      yearly: 'price_annual',
    });

    hoisted.priceIds.proAnnual = undefined;
    hoisted.priceIds.proYearly = 'price_yearly_only';
    expect(getListStripePriceIds().yearly).toBe('price_yearly_only');

    hoisted.priceIds.proYearly = undefined;
    expect(getListStripePriceIds().yearly).toBeNull();
  });
});

describe('ensurePriceLockForUser L78 survivor kills', () => {
  it('does not preserve a pro mapping when the user has no live subscription', async () => {
    // subscriptionId falsy + mapping.plan === 'pro' must stay on the list path.
    // `||` would wrongly take the subscription snapshot ($199).
    hoisted.subscriber = { subscriptionId: null, priceId: 'price_199' };
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      amount: 19900,
      interval: 'month',
      currency: 'usd',
    });
    hoisted.selectQueue.push([], [LIST_ROW]);

    await ensurePriceLockForUser('user_1', 'checkout');

    expect(hoisted.inserted[0]).toMatchObject({
      source: 'checkout',
      monthlyAmountCents: 1200,
      stripePriceIdMonthly: 'price_12',
    });
  });

  it('does not treat a non-pro subscriber mapping as a preserved lock', async () => {
    // subscriptionId present + mapping.plan !== 'pro' must stay on the list path.
    // `&& true` would call snapshotFromSubscriptionPriceId and drop list amounts.
    hoisted.subscriber = { subscriptionId: 'sub_max', priceId: 'price_max' };
    hoisted.mapping.mockReturnValue({
      plan: 'max',
      amount: 14900,
      interval: 'month',
      currency: 'usd',
    });
    hoisted.selectQueue.push([], [LIST_ROW]);

    await ensurePriceLockForUser('user_1', 'checkout');

    expect(hoisted.inserted[0]).toMatchObject({
      source: 'checkout',
      monthlyAmountCents: 1200,
      stripePriceIdMonthly: 'price_12',
    });
  });
});

describe('ensurePriceLockForUserSafely survivor kills', () => {
  it('warns and reports the ensure-failed operation + source', async () => {
    hoisted.selectQueue.push([], []);

    await ensurePriceLockForUserSafely('user_1', 'signup');

    expect(hoisted.loggerWarn).toHaveBeenCalledWith(
      '[price-lock] ensure failed',
      expect.anything()
    );
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Price lock ensure failed',
      expect.anything(),
      {
        operation: 'ensurePriceLockForUserSafely',
        source: 'signup',
      }
    );
  });
});

describe('backfillSubscriberPriceLocks survivor kills', () => {
  it('selects user id + priceId and keeps subscription/price SQL filters', async () => {
    hoisted.selectQueue.push([{ id: 'u_12', priceId: 'price_12' }]);
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      amount: 1200,
      interval: 'month',
      currency: 'usd',
    });

    const result = await backfillSubscriberPriceLocks();

    expect(result).toEqual({ scanned: 1, created: 1, unmapped: [] });

    const backfillSelect = hoisted.selectFields.find(
      fields => fields && 'id' in fields && 'priceId' in fields
    );
    expect(backfillSelect).toEqual(
      expect.objectContaining({
        id: expect.anything(),
        priceId: expect.anything(),
      })
    );

    const sqlTokens = collectSqlTokens(hoisted.whereArgs);
    expect(sqlTokens).toEqual(
      expect.arrayContaining([
        'name:stripe_subscription_id',
        'name:stripe_price_id',
        ' IS NOT NULL',
      ])
    );

    expect(hoisted.returningFields[0]).toEqual(
      expect.objectContaining({ id: expect.anything() })
    );
  });

  it('skips rows whose priceId is missing instead of treating them as unmapped', async () => {
    hoisted.selectQueue.push([
      { id: 'u_null', priceId: null },
      { id: 'u_12', priceId: 'price_12' },
    ]);
    hoisted.mapping.mockImplementation((id: string) =>
      id === 'price_12'
        ? { plan: 'pro', amount: 1200, interval: 'month', currency: 'usd' }
        : null
    );

    const result = await backfillSubscriberPriceLocks();

    expect(result.scanned).toBe(2);
    expect(result.created).toBe(1);
    expect(result.unmapped).toEqual([]);
    expect(hoisted.inserted).toHaveLength(1);
    expect(hoisted.inserted[0].userId).toBe('u_12');
  });
});
