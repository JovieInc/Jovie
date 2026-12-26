/**
 * Customer Sync - guards that end a billing status update early.
 *
 * Pure checks shared by updateUserBillingStatus and its fresh-data retry.
 */

import type {
  UpdateBillingStatusOptions,
  UpdateBillingStatusResult,
} from './types';

/**
 * A lookup that completed and found no row is terminal for this event; a
 * lookup that failed (database unavailable) stays retryable.
 */
export function isUserNotFound(result: {
  readonly success: boolean;
  readonly data?: unknown;
  readonly error?: string;
}): boolean {
  return result.success ? !result.data : result.error === 'User not found';
}

/**
 * A soft-deleted account is never granted a plan again: a renewal, retry or
 * reconciliation for a subscription that outlived the deletion must not
 * re-grant it (billing-lifecycle TLA-ts model). Downgrades still apply.
 * applyBillingUpdateWithAudit enforces the same rule in SQL, so a deletion
 * that commits after this read loses the write and the retry skips here.
 */
export function deletedUserSkip(
  isPro: boolean,
  user: { readonly id: string; readonly deletedAt?: Date | null }
): UpdateBillingStatusResult | null {
  if (!isPro || !user.deletedAt) return null;
  return {
    success: true,
    appUserId: user.id,
    skipped: true,
    skipReason: 'user_deleted',
    reason: 'Account is deleted; no plan is granted',
  };
}

export function repairConflict(
  options: UpdateBillingStatusOptions,
  current: {
    id: string;
    isPro: boolean | null;
    stripeCustomerId: string | null;
    billingVersion: number;
  }
): UpdateBillingStatusResult | null {
  const expected = options.repairFreeAccount;
  if (!expected) return null;
  if (
    current.id === expected.id &&
    current.isPro === false &&
    current.stripeCustomerId === options.stripeCustomerId &&
    current.billingVersion === expected.billingVersion
  )
    return null;
  return STALE_REPAIR;
}

export const STALE_REPAIR: UpdateBillingStatusResult = {
  success: true,
  skipped: true,
  skipReason: 'stale_event',
  reason: 'Account changed during reconciliation',
};
