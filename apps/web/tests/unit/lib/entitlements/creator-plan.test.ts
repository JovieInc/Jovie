import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARTIST_VISIBILITY_OFFER } from '@/lib/config/plan-prices';
import {
  canCreatorSendNotifications,
  getBatchCreatorEntitlements,
  getCreatorEntitlements,
  getCreatorEntitlementsWithOwner,
  getCreatorOwnerUserId,
  getCreatorPlanEntitlements,
} from '@/lib/entitlements/creator-plan';
import { getEntitlements } from '@/lib/entitlements/registry';

const {
  loggerErrorMock,
  loggerWarnMock,
  selectMock,
  fromMock,
  leftJoinMock,
  whereMock,
  orderByMock,
  limitMock,
  withRetryMock,
} = vi.hoisted(() => ({
  loggerErrorMock: vi.fn(),
  loggerWarnMock: vi.fn(),
  selectMock: vi.fn(),
  fromMock: vi.fn(),
  leftJoinMock: vi.fn(),
  whereMock: vi.fn(),
  orderByMock: vi.fn(),
  limitMock: vi.fn(),
  withRetryMock: vi.fn(async (operation: () => Promise<unknown>) =>
    operation()
  ),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: selectMock,
  },
  withRetry: withRetryMock,
}));

vi.mock('@/lib/stripe/config', () => ({
  getPriceMappingDetails: (id: string) =>
    id === 'price_visibility'
      ? { offerCapabilities: ARTIST_VISIBILITY_OFFER.pro.capabilities }
      : null,
  isLegacyFanSendPrice: (id: string | null | undefined) =>
    id === 'legacy-price',
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: loggerErrorMock,
    warn: loggerWarnMock,
  },
}));

function installQueryResult(rows: unknown[]) {
  limitMock.mockResolvedValue(rows);
  orderByMock.mockReturnValue({ limit: limitMock });
  whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });
  leftJoinMock.mockReturnValue({
    leftJoin: leftJoinMock,
    where: whereMock,
  });
  fromMock.mockReturnValue({
    leftJoin: leftJoinMock,
    where: whereMock,
  });
  selectMock.mockReturnValue({ from: fromMock });
}

function installBatchQueryResults(
  ownershipRows: unknown[],
  planRows: unknown[]
) {
  const ownershipWhereMock = vi.fn().mockResolvedValue(ownershipRows);
  const ownershipOrderByMock = vi.fn().mockReturnValue({
    where: ownershipWhereMock,
  });
  const ownershipLeftJoinMock = vi.fn();
  ownershipLeftJoinMock.mockReturnValue({
    leftJoin: ownershipLeftJoinMock,
    orderBy: ownershipOrderByMock,
  });
  const ownershipFromMock = vi.fn().mockReturnValue({
    leftJoin: ownershipLeftJoinMock,
  });

  const planWhereMock = vi.fn().mockResolvedValue(planRows);
  const planFromMock = vi.fn().mockReturnValue({
    where: planWhereMock,
  });

  selectMock
    .mockReturnValueOnce({ from: ownershipFromMock })
    .mockReturnValueOnce({ from: planFromMock });
}

describe('getCreatorEntitlements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('resolves the claimed owner plan in a single query', async () => {
    installQueryResult([
      {
        claimedUserId: 'user_claimed',
        claimedPlan: 'pro',
        claimedIsPro: true,
        claimedStripePriceId: 'legacy-price',
        legacyUserId: 'user_legacy',
        legacyPlan: 'free',
      },
    ]);

    const result = await getCreatorEntitlements('profile_123');

    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(orderByMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      plan: 'pro',
      entitlements: getEntitlements('pro'),
    });
  });

  it('falls back to the legacy owner only when no claim exists', async () => {
    installQueryResult([
      {
        claimedUserId: null,
        claimedPlan: null,
        legacyUserId: 'user_legacy',
        legacyPlan: 'pro',
        legacyIsPro: true,
        legacyStripePriceId: 'legacy-price',
      },
    ]);

    const result = await getCreatorEntitlements('profile_456');

    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(orderByMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      plan: 'pro',
      entitlements: getEntitlements('pro'),
    });
  });

  it('treats a cancelled subscriber still stored as pro as Free (JOV-17481)', async () => {
    installQueryResult([
      {
        claimedUserId: 'user_cancelled',
        claimedPlan: 'pro',
        claimedIsPro: false,
        claimedStripePriceId: 'legacy-price',
      },
    ]);

    expect(await getCreatorEntitlements('profile_cancelled')).toEqual({
      plan: 'free',
      entitlements: getEntitlements('free'),
    });
  });

  it('keeps legacy founding subscribers on Pro under the canonical plan id', async () => {
    installQueryResult([
      {
        claimedUserId: 'user_founding',
        claimedPlan: 'founding',
        claimedIsPro: true,
        claimedStripePriceId: 'legacy-price',
      },
    ]);

    expect(await getCreatorEntitlements('profile_founding')).toEqual({
      plan: 'pro',
      entitlements: getEntitlements('pro'),
    });
  });

  it('fails closed to free when the query errors', async () => {
    selectMock.mockImplementation(() => {
      throw new Error('db unavailable');
    });

    const result = await getCreatorEntitlements('profile_error');

    expect(result).toEqual({
      plan: 'free',
      entitlements: getEntitlements('free'),
    });
    expect(loggerErrorMock).toHaveBeenCalledWith(
      'Failed to load creator entitlements',
      expect.objectContaining({
        creatorProfileId: 'profile_error',
        error: expect.any(Error),
        helper: 'getCreatorEntitlements',
      }),
      'public-smart-link'
    );
  });
});

describe('getBatchCreatorEntitlements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deduplicates duplicate claim rows deterministically', async () => {
    installBatchQueryResults(
      [
        {
          creatorProfileId: 'profile_123',
          claimedUserId: 'user_a',
          legacyUserId: 'legacy_user',
        },
        {
          creatorProfileId: 'profile_123',
          claimedUserId: 'user_z',
          legacyUserId: 'legacy_user',
        },
      ],
      [
        {
          id: 'user_a',
          plan: 'pro',
          isPro: true,
          stripePriceId: 'legacy-price',
        },
        { id: 'user_z', plan: 'free' },
      ]
    );

    const result = await getBatchCreatorEntitlements(['profile_123']);

    expect(selectMock).toHaveBeenCalledTimes(2);
    expect(result.get('profile_123')).toEqual({
      plan: 'pro',
      entitlements: getEntitlements('pro'),
    });
  });
});

describe('trial expiry (read-time normalization)', () => {
  const NOW = new Date('2026-07-09T12:00:00.000Z');
  const FUTURE = new Date('2026-07-20T12:00:00.000Z');
  const PAST = new Date('2026-07-01T12:00:00.000Z');

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('grants trial entitlements while the trial window is open', async () => {
    installQueryResult([
      {
        claimedUserId: 'user_claimed',
        claimedPlan: 'trial',
        claimedTrialEndsAt: FUTURE,
        legacyUserId: null,
        legacyPlan: null,
        legacyTrialEndsAt: null,
      },
    ]);

    const result = await getCreatorEntitlements('profile_trial_active');

    expect(result).toEqual({
      plan: 'trial',
      entitlements: getEntitlements('trial'),
    });
  });

  it('fails closed to free once the trial has expired (plan column still trial)', async () => {
    installQueryResult([
      {
        claimedUserId: 'user_claimed',
        claimedPlan: 'trial',
        claimedTrialEndsAt: PAST,
        legacyUserId: null,
        legacyPlan: null,
        legacyTrialEndsAt: null,
      },
    ]);

    const result = await getCreatorEntitlements('profile_trial_expired');

    expect(result).toEqual({
      plan: 'free',
      entitlements: getEntitlements('free'),
    });
  });

  it('fails closed to free when plan is trial but trialEndsAt is missing', async () => {
    installQueryResult([
      {
        claimedUserId: null,
        claimedPlan: null,
        claimedTrialEndsAt: null,
        legacyUserId: 'user_legacy',
        legacyPlan: 'trial',
        legacyTrialEndsAt: null,
      },
    ]);

    const result = await getCreatorEntitlements('profile_trial_no_end');

    expect(result).toEqual({
      plan: 'free',
      entitlements: getEntitlements('free'),
    });
  });

  it('applies trial expiry in the batch lookup', async () => {
    installBatchQueryResults(
      [
        {
          creatorProfileId: 'profile_active',
          claimedUserId: 'user_active',
          legacyUserId: null,
        },
        {
          creatorProfileId: 'profile_expired',
          claimedUserId: 'user_expired',
          legacyUserId: null,
        },
      ],
      [
        { id: 'user_active', plan: 'trial', trialEndsAt: FUTURE },
        { id: 'user_expired', plan: 'trial', trialEndsAt: PAST },
      ]
    );

    const result = await getBatchCreatorEntitlements([
      'profile_active',
      'profile_expired',
    ]);

    expect(result.get('profile_active')).toEqual({
      plan: 'trial',
      entitlements: getEntitlements('trial'),
    });
    expect(result.get('profile_expired')).toEqual({
      plan: 'free',
      entitlements: getEntitlements('free'),
    });
  });
});

describe('paid fan send provenance', () => {
  it.each(['pro', 'max'] as const)(
    'preserves %s only for a verified legacy price',
    plan => {
      expect(getCreatorPlanEntitlements(plan, 'legacy-price')).toEqual(
        getEntitlements(plan)
      );

      for (const price of [
        'visibility-price',
        'unknown-price',
        null,
        undefined,
      ]) {
        const result = getCreatorPlanEntitlements(plan, price);
        expect(result.booleans.canSendNotifications).toBe(false);
        expect(result.limits).toEqual(getEntitlements(plan).limits);
      }
    }
  );

  it('does not let the convenience helper bypass resolved price provenance', async () => {
    installQueryResult([
      {
        claimedUserId: 'owner',
        claimedPlan: 'pro',
        claimedIsPro: true,
        claimedStripePriceId: 'visibility-price',
      },
    ]);

    expect(await canCreatorSendNotifications('artist')).toBe(false);
  });

  it('applies price provenance in the batch lookup', async () => {
    installBatchQueryResults(
      [
        {
          creatorProfileId: 'artist',
          claimedUserId: 'owner',
          legacyUserId: null,
        },
      ],
      [
        {
          id: 'owner',
          plan: 'pro',
          isPro: true,
          stripePriceId: 'visibility-price',
        },
      ]
    );

    expect(
      (await getBatchCreatorEntitlements(['artist'])).get('artist')
        ?.entitlements.booleans.canSendNotifications
    ).toBe(false);
  });
});

describe('getCreatorOwnerUserId', () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([
    [{ claimedUserId: 'claimed', legacyUserId: 'legacy' }, 'claimed'],
    [{ claimedUserId: null, legacyUserId: 'legacy' }, 'legacy'],
    [{ claimedUserId: null, legacyUserId: null }, null],
  ])(
    'uses claimed ownership before legacy ownership',
    async (row, expected) => {
      installQueryResult([row]);
      expect(await getCreatorOwnerUserId('artist')).toBe(expected);
      expect(orderByMock).toHaveBeenCalledOnce();
    }
  );
  it('returns null for a missing creator', async () => {
    installQueryResult([]);
    expect(await getCreatorOwnerUserId('missing')).toBeNull();
  });
  it('propagates lookup failure to prevent unreserved sends', async () => {
    installQueryResult([]);
    limitMock.mockRejectedValueOnce(new Error('offline'));
    await expect(getCreatorOwnerUserId('artist')).rejects.toThrow('offline');
  });
});

describe('exact-offer automation for background workers', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses claimed billing authority without inheriting an entitled legacy owner', async () => {
    installQueryResult([
      {
        claimedUserId: 'free-owner',
        claimedPlan: 'free',
        claimedIsPro: false,
        legacyUserId: 'paid-owner',
        legacyPlan: 'pro',
        legacyIsPro: true,
        legacyStripePriceId: 'price_visibility',
        legacyStripeSubscriptionId: 'sub_active',
      },
    ]);
    expect(
      (await getCreatorEntitlements('profile')).entitlements.booleans
        .canAutoCreateLinks
    ).toBe(false);
  });

  it('revalidates claimed billing on each job and preserves legacy fan sending separately', async () => {
    const row = {
      claimedUserId: 'owner',
      claimedPlan: 'pro',
      claimedIsPro: true,
      claimedStripePriceId: 'price_visibility',
      claimedStripeSubscriptionId: 'sub_active',
    };
    installQueryResult([row]);
    expect(
      (await getCreatorEntitlements('profile')).entitlements.booleans
        .canAutoCreateLinks
    ).toBe(true);
    installQueryResult([{ ...row, claimedIsPro: false }]);
    expect(
      (await getCreatorEntitlements('profile')).entitlements.booleans
        .canAutoCreateLinks
    ).toBe(false);
    const legacy = getCreatorPlanEntitlements('pro', 'legacy-price', {
      isPro: true,
      stripeSubscriptionId: 'sub_active',
    });
    expect(legacy.booleans.canAutoCreateLinks).toBe(false);
    expect(legacy.booleans.canSendNotifications).toBe(true);
  });

  it('resolves exact-offer eligibility identically for batched claimed and legacy owners', async () => {
    installBatchQueryResults(
      [
        {
          creatorProfileId: 'paid',
          claimedUserId: 'paid-owner',
          legacyUserId: 'free-owner',
        },
        {
          creatorProfileId: 'legacy',
          claimedUserId: null,
          legacyUserId: 'paid-owner',
        },
        {
          creatorProfileId: 'free',
          claimedUserId: 'free-owner',
          legacyUserId: 'paid-owner',
        },
        {
          creatorProfileId: 'revoked',
          claimedUserId: 'revoked-owner',
          legacyUserId: null,
        },
      ],
      [
        {
          id: 'paid-owner',
          plan: 'pro',
          isPro: true,
          stripePriceId: 'price_visibility',
          stripeSubscriptionId: 'sub_active',
        },
        { id: 'free-owner', plan: 'free', isPro: false },
        {
          id: 'revoked-owner',
          plan: 'pro',
          isPro: false,
          stripePriceId: 'price_visibility',
          stripeSubscriptionId: 'sub_old',
        },
      ]
    );
    const result = await getBatchCreatorEntitlements([
      'paid',
      'legacy',
      'free',
      'revoked',
      'missing',
    ]);
    for (const [profile, value] of result) {
      expect(value.entitlements.booleans.canAutoCreateLinks).toBe(
        profile === 'paid' || profile === 'legacy'
      );
    }
  });
});

it('returns entitlement and owner from one snapshot for autonomous actions', async () => {
  vi.clearAllMocks();
  installQueryResult([
    {
      claimedUserId: 'claimed-owner',
      claimedPlan: 'pro',
      claimedIsPro: true,
      claimedStripePriceId: 'price_visibility',
      claimedStripeSubscriptionId: 'sub_active',
      legacyUserId: 'other-owner',
      legacyPlan: 'free',
    },
  ]);
  const result = await getCreatorEntitlementsWithOwner('profile');
  expect(result.ownerUserId).toBe('claimed-owner');
  expect(result.entitlements.booleans.canAutoCreateLinks).toBe(true);
  expect(selectMock).toHaveBeenCalledTimes(1);
});
