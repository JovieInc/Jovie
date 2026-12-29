import { describe, expect, it } from 'vitest';

import {
  CANONICAL_PLAN_IDS,
  CANONICAL_PLANS,
  type CanonicalPlanId,
} from '@/constants/plans';
import { ENTITLEMENT_REGISTRY, type PlanId } from '@/lib/entitlements/registry';

describe('canonical plan ids', () => {
  it('derives marketing plan ids from entitlement PlanId', () => {
    const ids: CanonicalPlanId[] = ['free', 'pro', 'max'];
    for (const id of ids) {
      const planId: PlanId = id;
      expect(ENTITLEMENT_REGISTRY[planId].marketing.displayName).toBeTruthy();
    }
  });

  it('lists every canonical plan in tier order without trial', () => {
    expect(CANONICAL_PLAN_IDS).toEqual(['free', 'pro', 'max']);
    expect(CANONICAL_PLANS.map(plan => plan.id)).toEqual(CANONICAL_PLAN_IDS);
    expect(CANONICAL_PLAN_IDS).not.toContain('trial');
  });
});
