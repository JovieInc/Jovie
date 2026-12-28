import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_PRICE_VERSION_ID } from '@/lib/billing/price-versions';

vi.mock('server-only', () => ({}));

const hoisted = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  subscriber: null as {
    createdAt?: Date;
    subscriptionId: string | null;
    priceId: string | null;
  } | null,
  inserted: [] as Record<string, unknown>[],
  updated: [] as Record<string, unknown>[],
  captureError: vi.fn().mockResolvedValue(undefined),
  mapping: vi.fn(),
  monthly: 'current',
}));

// A tiny chainable fake: every select() pops the next queued result, every
// insert() records its values and resolves its returning() to one row.
function makeClient() {
  const chain = (result: () => unknown[]) => {
    const node: Record<string, unknown> = {};
    for (const key of ['from', 'where', 'leftJoin', 'orderBy']) {
      node[key] = () => node;
    }
    node.limit = () => Promise.resolve(result());
    node.then = (resolve: (v: unknown) => void) => resolve(result());
    return node;
  };
  return {
    select: (fields?: Record<string, unknown>) =>
      chain(() =>
        fields && 'subscriptionId' in fields
          ? hoisted.subscriber
            ? [hoisted.subscriber]
            : []
          : (hoisted.selectQueue.shift() ?? [])
      ),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        hoisted.updated.push(v);
        return { where: () => Promise.resolve() };
      },
    }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        hoisted.inserted.push(v);
        const done = {
          onConflictDoNothing: () => done,
          returning: () => Promise.resolve([{ id: 'lock_row' }]),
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
vi.mock('@/lib/stripe/price-id-mapping', () => ({
  SUPERSEDED_PRO_PRICE_IDS: { original: 'current' },
}));
vi.mock('@/lib/stripe/price-ids', () => ({
  getStripePriceIds: () => ({
    artistVisibilityProMonthly: hoisted.monthly,
    proAnnual: 'price_annual',
  }),
}));
vi.mock('@/lib/stripe/config', () => ({
  getPriceMappingDetails: hoisted.mapping,
}));

const {
  backfillSubscriberPriceLocks,
  ensurePriceLockForUser,
  ensurePriceLockForUserSafely,
  getPriceLockForUser,
  getCheckoutAmountForUser,
  resolveCheckoutPriceForUser,
  snapshotFromSubscriptionPriceId,
} = await import('./price-lock.server');

const ROW = {
  id: 'lock_1',
  userId: 'user_1',
  plan: 'pro',
  priceVersionId: 'pro-2026-10-20-m12',
  currency: 'usd',
  monthlyAmountCents: 1200,
  yearlyAmountCents: null,
  stripePriceIdMonthly: 'price_12',
  stripePriceIdYearly: null,
  source: 'signup',
  lockedAt: new Date('2026-10-29T00:00:00.000Z'),
  reconcileStatus: null,
  reconciledAt: null,
  createdAt: new Date('2026-10-29T00:00:00.000Z'),
};

beforeEach(() => {
  hoisted.selectQueue.length = 0;
  hoisted.inserted.length = 0;
  hoisted.updated.length = 0;
  hoisted.subscriber = null;
  hoisted.monthly = ROW.stripePriceIdMonthly;
  hoisted.captureError.mockClear();
  hoisted.mapping.mockReset();
});

describe('ensurePriceLockForUser', () => {
  it('returns the existing lock without writing (first write wins)', async () => {
    hoisted.selectQueue.push([ROW]);
    const lock = await ensurePriceLockForUser('user_1', 'checkout');
    expect(lock.priceVersionId).toBe('pro-2026-10-20-m12');
    expect(hoisted.inserted).toEqual([]);
  });

  it('locks a new signup to the current list version with the live Stripe ids', async () => {
    hoisted.selectQueue.push([], [ROW]);
    const lock = await ensurePriceLockForUser(
      'user_1',
      'signup',
      undefined,
      new Date('2026-10-29T00:00:00.000Z')
    );
    expect(hoisted.inserted).toHaveLength(1);
    expect(hoisted.inserted[0]).toMatchObject({
      userId: 'user_1',
      plan: 'pro',
      priceVersionId: CURRENT_PRICE_VERSION_ID,
      monthlyAmountCents: 2000,
      yearlyAmountCents: null,
      stripePriceIdMonthly: 'price_12',
      stripePriceIdYearly: null,
      source: 'signup',
    });
    // Whatever row won the insert is the lock, at that row's price.
    expect(lock.monthlyAmountCents).toBe(ROW.monthlyAmountCents);
  });

  it('preserves a subscriber price on first access before daily backfill', async () => {
    hoisted.subscriber = { subscriptionId: 'sub_199', priceId: 'price_199' };
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      amount: 19900,
      interval: 'month',
      currency: 'usd',
    });
    hoisted.selectQueue.push(
      [],
      [
        {
          ...ROW,
          source: 'backfill_subscription',
          monthlyAmountCents: 19900,
          stripePriceIdMonthly: 'price_199',
        },
      ]
    );
    const lock = await ensurePriceLockForUser('user_1', 'first_view');
    expect(hoisted.inserted[0]).toMatchObject({
      userId: 'user_1',
      source: 'backfill_subscription',
      monthlyAmountCents: 19900,
      stripePriceIdMonthly: 'price_199',
    });
    expect(lock.monthlyAmountCents).toBe(19900);
  });

  it('does not overwrite an unknown subscriber price with the current list', async () => {
    hoisted.subscriber = {
      subscriptionId: 'sub_unknown',
      priceId: 'price_unknown',
    };
    hoisted.mapping.mockReturnValue(null);
    hoisted.selectQueue.push([]);
    await expect(ensurePriceLockForUser('user_1', 'checkout')).rejects.toThrow(
      /subscriber price/
    );
    expect(hoisted.inserted).toEqual([]);
  });

  it('returns the concurrent first writer instead of replacing their signup snapshot', async () => {
    hoisted.selectQueue.push(
      [],
      [{ ...ROW, monthlyAmountCents: 900, stripePriceIdMonthly: 'price_9' }]
    );
    const lock = await ensurePriceLockForUser('user_1', 'checkout');
    expect(lock.monthlyAmountCents).toBe(900);
    expect(lock.stripePriceIdMonthly).toBe('price_9');
    expect(hoisted.inserted).toHaveLength(1);
  });

  it('does not substitute a legacy product alias for the current offer', async () => {
    hoisted.selectQueue.push([ROW]);
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      amount: 2900,
      interval: 'month',
      legacy: true,
    });
    await expect(
      resolveCheckoutPriceForUser(ROW.userId, 'retired')
    ).rejects.toThrow(/locked price/);
  });

  it('throws when the insert did not persist (checkout then fails closed)', async () => {
    hoisted.selectQueue.push([], []);
    await expect(ensurePriceLockForUser('user_1', 'checkout')).rejects.toThrow(
      /did not persist/
    );
  });

  it('the safe wrapper never throws and reports to error tracking', async () => {
    hoisted.selectQueue.push([], []);
    await expect(
      ensurePriceLockForUserSafely('user_1', 'signup')
    ).resolves.toBeUndefined();
    expect(hoisted.captureError).toHaveBeenCalledTimes(1);
  });

  it('getPriceLockForUser is null when none exists', async () => {
    hoisted.selectQueue.push([]);
    expect(await getPriceLockForUser('user_1')).toBeNull();
  });
});

describe('snapshotFromSubscriptionPriceId', () => {
  it('maps a $12 subscription price to the registered $12 version', () => {
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      amount: 1200,
      interval: 'month',
      currency: 'usd',
    });
    expect(snapshotFromSubscriptionPriceId('price_12')?.priceVersionId).toBe(
      'pro-2026-10-20-m12'
    );
  });

  it('returns null for an unmapped price and for non-pro plans', () => {
    hoisted.mapping.mockReturnValue(null);
    expect(snapshotFromSubscriptionPriceId('price_x')).toBeNull();
    hoisted.mapping.mockReturnValue({
      plan: 'max',
      amount: 14900,
      interval: 'month',
      currency: 'usd',
    });
    expect(snapshotFromSubscriptionPriceId('price_max')).toBeNull();
  });
});

describe('backfillSubscriberPriceLocks', () => {
  it('creates a lock per paying subscriber from the price they pay and reports unmapped prices', async () => {
    hoisted.selectQueue.push([
      { id: 'u_12', priceId: 'price_12' },
      { id: 'u_199', priceId: 'price_199' },
      { id: 'u_unknown', priceId: 'price_unknown' },
    ]);
    hoisted.mapping.mockImplementation((id: string) =>
      id === 'price_12'
        ? { plan: 'pro', amount: 1200, interval: 'month', currency: 'usd' }
        : id === 'price_199'
          ? { plan: 'pro', amount: 19900, interval: 'month', currency: 'usd' }
          : null
    );
    const result = await backfillSubscriberPriceLocks();
    expect(result).toEqual({
      scanned: 3,
      created: 2,
      unmapped: ['u_unknown'],
    });
    expect(hoisted.inserted.map(v => [v.userId, v.priceVersionId])).toEqual([
      ['u_12', 'pro-2026-10-20-m12'],
      ['u_199', 'sub-price:price_199'],
    ]);
    expect(
      hoisted.inserted.every(v => v.source === 'backfill_subscription')
    ).toBe(true);
  });
});

describe('resolveCheckoutPriceForUser', () => {
  it('charges the locked price for the list id the browser sent', async () => {
    hoisted.selectQueue.push([ROW]);
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      interval: 'month',
      amount: 1900,
    });
    const { decision } = await resolveCheckoutPriceForUser(
      'user_1',
      'price_19'
    );
    expect(decision).toMatchObject({
      kind: 'locked',
      priceId: 'price_12',
      substituted: true,
    });
  });

  it('creates the lock on first need', async () => {
    hoisted.selectQueue.push([], [ROW]);
    hoisted.mapping.mockReturnValue({
      plan: 'pro',
      interval: 'month',
      amount: 1200,
    });
    const { decision } = await resolveCheckoutPriceForUser(
      'user_1',
      'price_12'
    );
    expect(hoisted.inserted).toHaveLength(1);
    expect(hoisted.inserted[0].source).toBe('checkout');
    expect(decision.kind).toBe('locked');
  });
});

it('alerts once and refuses a lock without a billable price', async () => {
  hoisted.selectQueue.push([{ ...ROW, stripePriceIdMonthly: null }]);
  hoisted.mapping.mockReturnValue({ plan: 'pro', interval: 'month' });
  await expect(getCheckoutAmountForUser(ROW.userId, 'current')).rejects.toThrow(
    /locked price/
  );
  expect(hoisted.captureError).toHaveBeenCalledTimes(1);
});
it('quotes the signup amount after a list change', async () => {
  hoisted.selectQueue.push([ROW]);
  hoisted.mapping.mockReturnValue({
    plan: 'pro',
    interval: 'month',
    amount: 2000,
  });
  expect(await getCheckoutAmountForUser(ROW.userId, 'current')).toEqual({
    amountCents: ROW.monthlyAmountCents,
    currency: 'usd',
    interval: 'month',
  });
});

it('recovers the signup version before writing a delayed first lock', async () => {
  hoisted.subscriber = {
    createdAt: ROW.lockedAt,
    subscriptionId: null,
    priceId: null,
  };
  hoisted.monthly = 'current';
  hoisted.mapping.mockReturnValue({
    plan: 'pro',
    amount: ROW.monthlyAmountCents,
    currency: 'usd',
    interval: 'month',
  });
  hoisted.selectQueue.push([], [ROW]);
  await ensurePriceLockForUser(ROW.userId, 'first_view');
  expect(hoisted.inserted[0]).toMatchObject({
    priceVersionId: ROW.priceVersionId,
    stripePriceIdMonthly: 'original',
  });
});
it('refuses an unknown retirement lineage without inserting the new list price', async () => {
  hoisted.subscriber = {
    createdAt: ROW.lockedAt,
    subscriptionId: null,
    priceId: null,
  };
  hoisted.selectQueue.push([]);
  await expect(
    resolveCheckoutPriceForUser(ROW.userId, 'current')
  ).rejects.toThrow(/locked price/);
  expect(hoisted.inserted).toHaveLength(0);
  expect(hoisted.captureError).toHaveBeenCalledTimes(1);
});
it('refuses a persisted late lock whose signup price is unprovable', async () => {
  hoisted.selectQueue.push(
    [
      {
        ...ROW,
        priceVersionId: CURRENT_PRICE_VERSION_ID,
        monthlyAmountCents: 2000,
        stripePriceIdMonthly: 'current',
        source: 'first_view',
      },
    ],
    [{ createdAt: ROW.lockedAt }]
  );
  hoisted.mapping.mockReturnValue({
    plan: 'pro',
    amount: 2000,
    interval: 'month',
  });
  await expect(
    resolveCheckoutPriceForUser(ROW.userId, 'current')
  ).rejects.toThrow(/locked price/);
  expect(hoisted.inserted).toHaveLength(0);
  expect(hoisted.captureError).toHaveBeenCalledTimes(1);
});
it('refuses the current price mistakenly stored against a signup amount', async () => {
  hoisted.selectQueue.push([{ ...ROW, stripePriceIdMonthly: 'current' }]);
  hoisted.mapping.mockReturnValue({
    plan: 'pro',
    amount: 2000,
    interval: 'month',
  });
  await expect(
    resolveCheckoutPriceForUser(ROW.userId, 'current')
  ).rejects.toThrow(/locked price/);
  expect(hoisted.captureError).toHaveBeenCalledTimes(1);
});

const LATE_ROW = {
  ...ROW,
  priceVersionId: CURRENT_PRICE_VERSION_ID,
  monthlyAmountCents: 2000,
  stripePriceIdMonthly: 'current',
  source: 'first_view',
};
it('gives an artist back the price they joined at after a late lock', async () => {
  hoisted.monthly = 'current';
  hoisted.subscriber = {
    createdAt: ROW.lockedAt,
    subscriptionId: null,
    priceId: null,
  };
  hoisted.mapping.mockImplementation(id => ({
    plan: 'pro',
    amount: id === 'original' ? 1200 : 2000,
    currency: 'usd',
    interval: 'month',
  }));
  hoisted.selectQueue.push(
    [LATE_ROW],
    [{ ...ROW, stripePriceIdMonthly: 'original' }]
  );
  await expect(
    getCheckoutAmountForUser(ROW.userId, 'current')
  ).resolves.toMatchObject({ amountCents: 1200 });
  expect(hoisted.updated).toEqual([
    expect.objectContaining({
      priceVersionId: ROW.priceVersionId,
      monthlyAmountCents: 1200,
      stripePriceIdMonthly: 'original',
    }),
  ]);
});
it.each([
  ['a paying subscriber', ROW.lockedAt, 'sub_20'],
  ['an artist who joined at today’s price', new Date('2026-12-27'), null],
])('leaves the lock of %s alone', async (_who, createdAt, subscriptionId) => {
  hoisted.monthly = 'current';
  hoisted.subscriber = { createdAt, subscriptionId, priceId: null };
  hoisted.selectQueue.push([LATE_ROW]);
  const lock = await ensurePriceLockForUser(ROW.userId, 'first_view');
  expect(lock.monthlyAmountCents).toBe(2000);
  expect(hoisted.updated).toEqual([]);
});
