import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isProPlan } from '@/lib/entitlements/registry';

const { getEntitlementsMock } = vi.hoisted(() => ({
  getEntitlementsMock: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/db/schema/analytics', () => ({ serverAnalyticsEvents: {} }));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: vi.fn() }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: getEntitlementsMock,
}));

import { getUpgradePlanState } from './upgrade-offer';

describe('getUpgradePlanState', () => {
  beforeEach(() => {
    getEntitlementsMock.mockReset();
  });

  it('is true for a buyer on a paid plan', async () => {
    getEntitlementsMock.mockResolvedValue({ isPro: true, isTrialing: false });
    await expect(getUpgradePlanState()).resolves.toEqual({
      alreadyOnPlan: true,
      trialDaysRemaining: null,
    });
  });

  it('recognizes a founder with a zero balance as Pro, outside the reverse trial', async () => {
    const plan = 'founding';
    getEntitlementsMock.mockResolvedValue({
      plan,
      isPro: isProPlan(plan),
      isTrialing: false,
    });
    await expect(getUpgradePlanState()).resolves.toEqual({
      alreadyOnPlan: true,
      trialDaysRemaining: null,
    });
  });

  it('is false during the reverse trial a new claim starts', async () => {
    getEntitlementsMock.mockResolvedValue({
      isPro: true,
      isTrialing: true,
      trialDaysRemaining: 5,
    });
    await expect(getUpgradePlanState()).resolves.toEqual({
      alreadyOnPlan: false,
      trialDaysRemaining: 5,
    });
  });

  it('is false on the free plan', async () => {
    getEntitlementsMock.mockResolvedValue({ isPro: false, isTrialing: false });
    await expect(getUpgradePlanState()).resolves.toEqual({
      alreadyOnPlan: false,
      trialDaysRemaining: null,
    });
  });

  it('is false when the entitlement lookup fails', async () => {
    getEntitlementsMock.mockRejectedValue(new Error('billing down'));
    await expect(getUpgradePlanState()).resolves.toEqual({
      alreadyOnPlan: false,
      trialDaysRemaining: null,
    });
  });
});
