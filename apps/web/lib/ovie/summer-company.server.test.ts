import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  stripeMetrics: vi.fn(),
  mercuryMetrics: vi.fn(),
  lybMrr: vi.fn(),
  founderAccounts: vi.fn(),
  sessionsList: vi.fn(),
  dbResults: [] as unknown[],
  env: { STRIPE_SECRET_KEY: 'sk_test_x' as string | undefined },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/admin/stripe-metrics', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/admin/stripe-metrics')>()),
  getAdminStripeOverviewMetrics: hoisted.stripeMetrics,
}));
vi.mock('@/lib/admin/mercury-metrics', () => ({
  getAdminMercuryMetrics: hoisted.mercuryMetrics,
}));
vi.mock('./lyb-mrr.server', () => ({ getLybDailyMrr: hoisted.lybMrr }));
vi.mock('./summer-founder-cohort.server', () => ({
  getSummerFounderAccounts: hoisted.founderAccounts,
}));
vi.mock('@/lib/env-server', () => ({ env: hoisted.env }));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: { list: hoisted.sessionsList } } },
}));
vi.mock('@/constants/domains', () => ({
  getProfileUrl: (handle: string) => `https://jov.ie/${handle}`,
}));
vi.mock('@/lib/db', () => {
  // Every builder method chains; awaiting a query yields the next queued result.
  const query = (): unknown =>
    new Proxy(
      {},
      {
        get(_target, property) {
          if (property === 'then') {
            const result = hoisted.dbResults.shift();
            return (resolve: (value: unknown) => void) => resolve(result);
          }
          return () => query();
        },
      }
    );
  return { db: { select: () => query() } };
});

const { getSummerCohort, getSummerRevenue } = await import(
  './summer-company.server'
);

const NOW = new Date('2026-09-26T12:00:00.000Z');
const lybRecord = { schema: 'jovie.lyb-daily-mrr/v1', state: 'unavailable' };

describe('getSummerRevenue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.dbResults.length = 0;
    hoisted.lybMrr.mockResolvedValue(lybRecord);
    hoisted.mercuryMetrics.mockResolvedValue({
      isConfigured: false,
      isAvailable: false,
    });
  });

  it('reports Jovie Stripe MRR and passes the LYB record through', async () => {
    hoisted.lybMrr.mockResolvedValue({
      ...lybRecord,
      state: 'fresh',
      mrrCents: 2250,
    });
    hoisted.stripeMetrics.mockResolvedValue({
      mrrUsd: 120,
      arrUsd: 1440,
      mrrWowPct: 20,
      activeSubscribers: 3,
      excludedInternalSubscribers: 1,
      excludedInternalMrrUsd: 199,
      isConfigured: true,
      isAvailable: true,
    });
    await expect(getSummerRevenue(NOW)).resolves.toEqual({
      observedAt: NOW.toISOString(),
      jovie: {
        metricScope: 'customer_only',
        mrrUsd: 120,
        arrUsd: 1440,
        mrrWowPct: 20,
        activeSubscriptions: 3,
        excludedInternal: 1,
        excludedInternalMrrUsd: 199,
        rawMrrUsd: 319,
        rawActiveSubscriptions: 4,
        syntheticHealth: { mrrUsd: 199, activeSubscriptions: 1 },
        source: 'stripe',
      },
      lyb: { ...lybRecord, state: 'fresh', mrrCents: 2250 },
      companyMrrUsd: 142.5,
      cash: { status: 'unavailable', reason: 'mercury_not_configured' },
    });
  });

  it('reports Mercury cash from the read-only token and never turns a failure into $0', async () => {
    hoisted.dbResults.push([]);
    hoisted.stripeMetrics.mockResolvedValue({
      mrrUsd: 0,
      activeSubscribers: 0,
      excludedInternalSubscribers: 0,
      excludedInternalMrrUsd: 0,
      isConfigured: true,
      isAvailable: true,
    });
    hoisted.mercuryMetrics.mockResolvedValue({
      balanceUsd: 812.5,
      burnRateUsd: 4100,
      burnWindowDays: 30,
      burnRateAvailable: true,
      observedAtIso: '2026-09-26T11:59:00.000Z',
      isConfigured: true,
      isAvailable: true,
      defaultStatus: 'dead',
    });
    await expect(getSummerRevenue(NOW)).resolves.toMatchObject({
      cash: {
        balanceUsd: 812.5,
        burnRateUsd: 4100,
        burnWindowDays: 30,
        defaultStatus: 'dead',
        observedAt: '2026-09-26T11:59:00.000Z',
        source: 'mercury',
      },
    });
    hoisted.mercuryMetrics.mockRejectedValue(new Error('boom'));
    await expect(getSummerRevenue(NOW)).resolves.toMatchObject({
      cash: { status: 'unavailable', reason: 'mercury_request_failed' },
    });
  });

  it('reads Stripe metrics through the shared internal-customer default', async () => {
    hoisted.stripeMetrics.mockResolvedValue({
      mrrUsd: 0,
      activeSubscribers: 0,
      excludedInternalSubscribers: 1,
      excludedInternalMrrUsd: 199,
      isConfigured: true,
      isAvailable: true,
    });
    await getSummerRevenue(NOW);
    // No private classifier: the default in stripe-metrics applies the email
    // rules and the account_class lookup for every surface alike.
    expect(hoisted.stripeMetrics).toHaveBeenCalledWith();
  });

  it.each([
    [{ isConfigured: false, isAvailable: false }, 'stripe_not_configured'],
    [{ isConfigured: true, isAvailable: false }, 'stripe_request_failed'],
  ])(
    'never reports a fake zero when Stripe cannot answer',
    async (metrics, reason) => {
      hoisted.dbResults.push([]);
      hoisted.stripeMetrics.mockResolvedValue({
        mrrUsd: 0,
        activeSubscribers: 0,
        ...metrics,
      });
      const revenue = await getSummerRevenue(NOW);
      expect(revenue.jovie).toEqual({ status: 'unavailable', reason });
    }
  );

  it('marks LYB unavailable when its read throws', async () => {
    hoisted.dbResults.push([]);
    hoisted.stripeMetrics.mockResolvedValue({
      mrrUsd: 1,
      activeSubscribers: 1,
      isConfigured: true,
      isAvailable: true,
    });
    hoisted.lybMrr.mockRejectedValue(new Error('boom'));
    const revenue = await getSummerRevenue(NOW);
    expect(revenue.lyb).toEqual({
      status: 'unavailable',
      reason: 'lyb_mrr_failed',
    });
  });
});

describe('getSummerCohort', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.dbResults.length = 0;
    hoisted.env.STRIPE_SECRET_KEY = 'sk_test_x';
  });

  it('reads diagnostic accounts without Stripe or outreach cohort queries', async () => {
    hoisted.env.STRIPE_SECRET_KEY = undefined;
    const cohort = {
      total: 4,
      rows: [{ id: 'u1', displayName: 'Account' }],
      purpose: 'activation_diagnosis',
    };
    hoisted.founderAccounts.mockResolvedValue(cohort);
    await expect(getSummerCohort('accounts_created', 10, NOW)).resolves.toEqual(
      cohort
    );
    expect(hoisted.founderAccounts).toHaveBeenCalledExactlyOnceWith(10, NOW);
    expect(hoisted.sessionsList).not.toHaveBeenCalled();
    expect(hoisted.dbResults).toEqual([]);
  });

  it('lists claimed artists with profile links and a total', async () => {
    hoisted.dbResults.push(
      [
        {
          id: 'p1',
          username: 'tim',
          displayName: null,
          email: 'tim@example.com',
          claimedAt: new Date('2026-09-01T00:00:00.000Z'),
        },
      ],
      [{ total: 7 }],
      [{ total: 50 }]
    );
    await expect(getSummerCohort('claimed_artists', 10)).resolves.toEqual({
      metricScope: 'customer_only',
      total: 7,
      excludedInternal: 50,
      customerTotal: 7,
      rawTotal: 57,
      syntheticHealth: { total: 50 },
      rows: [
        {
          id: 'p1',
          displayName: 'tim',
          profileUrl: 'https://jov.ie/tim',
          email: 'tim@example.com',
          detail: 'claimed 2026-09-01T00:00:00.000Z',
        },
      ],
    });
  });

  it('lists churned users with their cancellation time', async () => {
    hoisted.dbResults.push(
      [
        {
          id: 'u1',
          name: 'Ada',
          email: null,
          cancelledAt: new Date('2026-09-10T00:00:00.000Z'),
        },
      ],
      [{ total: 1 }],
      [{ total: 2 }]
    );
    await expect(getSummerCohort('churned', 10)).resolves.toEqual({
      metricScope: 'customer_only',
      total: 1,
      excludedInternal: 2,
      customerTotal: 1,
      rawTotal: 3,
      syntheticHealth: { total: 2 },
      rows: [
        {
          id: 'u1',
          displayName: 'Ada',
          detail: 'subscription cancelled 2026-09-10T00:00:00.000Z',
        },
      ],
    });
  });

  it('is unavailable for abandoned checkouts without Stripe', async () => {
    hoisted.env.STRIPE_SECRET_KEY = undefined;
    await expect(
      getSummerCohort('checkout_abandoned', 10, NOW)
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'stripe_not_configured',
    });
    expect(hoisted.sessionsList).not.toHaveBeenCalled();
  });

  it('is unavailable when Stripe fails', async () => {
    hoisted.sessionsList.mockRejectedValue(new Error('stripe down'));
    await expect(
      getSummerCohort('checkout_abandoned', 10, NOW)
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'stripe_request_failed',
    });
  });

  it('maps expired checkouts while preserving external QA-like customer addresses', async () => {
    const created = Math.floor(NOW.getTime() / 1000) - 3600;
    hoisted.sessionsList.mockResolvedValue({
      has_more: false,
      data: [
        { id: 'cs_1', mode: 'subscription', customer: 'cus_1', created },
        { id: 'cs_2', mode: 'payment', customer: 'cus_2', created },
        { id: 'cs_3', mode: 'subscription', customer: null, created },
        { id: 'cs_4', mode: 'subscription', customer: 'cus_3', created },
      ],
    });
    hoisted.dbResults.push([
      {
        id: 'u1',
        name: null,
        email: 'a@band.com',
        stripeCustomerId: 'cus_1',
      },
      {
        id: 'u2',
        name: null,
        email: 'e2e-checkout@jov.ie',
        stripeCustomerId: 'cus_2',
      },
      {
        id: 'u3',
        name: null,
        email: 'qa-fan@gmail.com',
        stripeCustomerId: 'cus_3',
      },
    ]);
    const cohort = await getSummerCohort('checkout_abandoned', 10, NOW);
    expect(hoisted.sessionsList).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'expired' })
    );
    expect(cohort).toEqual({
      metricScope: 'customer_only',
      total: 2,
      excludedInternal: 1,
      customerTotal: 2,
      rawTotal: 3,
      syntheticHealth: { total: 1 },
      rows: [
        {
          id: 'u1',
          displayName: 'a@band.com',
          email: 'a@band.com',
          detail: `checkout expired ${new Date(created * 1000).toISOString()}`,
        },
        {
          id: 'u3',
          displayName: 'qa-fan@gmail.com',
          email: 'qa-fan@gmail.com',
          detail: `checkout expired ${new Date(created * 1000).toISOString()}`,
        },
      ],
    });
  });

  it('returns an empty cohort without a user query when nothing expired', async () => {
    hoisted.sessionsList.mockResolvedValue({ has_more: false, data: [] });
    await expect(
      getSummerCohort('checkout_abandoned', 10, NOW)
    ).resolves.toEqual({
      metricScope: 'customer_only',
      total: 0,
      excludedInternal: 0,
      customerTotal: 0,
      rawTotal: 0,
      syntheticHealth: { total: 0 },
      rows: [],
    });
  });
});
