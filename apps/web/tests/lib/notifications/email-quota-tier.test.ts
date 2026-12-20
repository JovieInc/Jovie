import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  creatorEntitlements: vi.fn(),
  selectRows: vi.fn(),
  insertValues: vi.fn(),
  updateSet: vi.fn(),
}));

vi.mock('@/lib/entitlements/creator-plan', () => ({
  getCreatorEntitlements: mocks.creatorEntitlements,
  getCreatorOwnerUserId: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: mocks.selectRows }) }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        mocks.insertValues(values);
        const returning = async () => [{ id: 'quota-1', ...values }];
        // The create tolerates a concurrent first send (ON CONFLICT DO NOTHING).
        return { returning, onConflictDoNothing: () => ({ returning }) };
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        mocks.updateSet(values);
        return {
          where: () => ({
            returning: async () => [{ ...existingRow(), ...values }],
          }),
        };
      },
    }),
  },
}));

import { checkQuota, QUOTA_LIMITS } from '@/lib/notifications/quota';

const future = new Date(Date.now() + 86_400_000);

function existingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'quota-1',
    creatorProfileId: 'profile-1',
    dailyLimit: QUOTA_LIMITS.free.daily,
    monthlyLimit: QUOTA_LIMITS.free.monthly,
    dailySent: 0,
    monthlySent: 0,
    dailyResetAt: future,
    monthlyResetAt: future,
    hasCustomLimits: false,
    metadata: { planTier: 'free' },
    ...overrides,
  };
}

describe('email quota tier follows the creator plan (JOV-17481)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a paid creator quota at the paid tier, not Free', async () => {
    mocks.selectRows.mockResolvedValue([]);
    mocks.creatorEntitlements.mockResolvedValue({ plan: 'pro' });

    const result = await checkQuota('profile-1');

    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        dailyLimit: QUOTA_LIMITS.pro.daily,
        monthlyLimit: QUOTA_LIMITS.pro.monthly,
        metadata: { planTier: 'pro' },
      })
    );
    expect(result.limits).toEqual({
      daily: QUOTA_LIMITS.pro.daily,
      monthly: QUOTA_LIMITS.pro.monthly,
    });
  });

  it('raises a stored Free-tier row when the creator is on Max', async () => {
    mocks.selectRows.mockResolvedValue([existingRow({ dailySent: 100 })]);
    mocks.creatorEntitlements.mockResolvedValue({ plan: 'max' });

    const result = await checkQuota('profile-1');

    expect(result.allowed).toBe(true);
    expect(result.limits).toEqual({
      daily: QUOTA_LIMITS.enterprise.daily,
      monthly: QUOTA_LIMITS.enterprise.monthly,
    });
  });

  it('keeps admin custom limits', async () => {
    mocks.selectRows.mockResolvedValue([
      existingRow({ hasCustomLimits: true, dailyLimit: 7, monthlyLimit: 70 }),
    ]);
    mocks.creatorEntitlements.mockResolvedValue({ plan: 'max' });

    const result = await checkQuota('profile-1');

    expect(result.limits).toEqual({ daily: 7, monthly: 70 });
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it('keeps Free creators on the Free tier', async () => {
    mocks.selectRows.mockResolvedValue([existingRow()]);
    mocks.creatorEntitlements.mockResolvedValue({ plan: 'free' });

    const result = await checkQuota('profile-1');

    expect(result.limits).toEqual({
      daily: QUOTA_LIMITS.free.daily,
      monthly: QUOTA_LIMITS.free.monthly,
    });
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });
});
