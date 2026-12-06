import 'server-only';

import { readCachedBillingStatus } from '@/lib/billing/status-cache';
import { logEntitlementDenial } from './demand-signal';
import { getPlanDisplayName } from './registry';
import { getCurrentUserEntitlements } from './server';

export type TasksUpgradeRequiredCode =
  | 'TASKS_WORKSPACE_LOCKED'
  | 'RELEASE_PLAN_LOCKED';

export class TasksUpgradeRequiredError extends Error {
  readonly code: TasksUpgradeRequiredCode;

  constructor(code: TasksUpgradeRequiredCode, message: string) {
    super(message);
    this.name = 'TasksUpgradeRequiredError';
    this.code = code;
  }
}

/**
 * Tasks page mount gate after checkout.
 *
 * `/api/billing/status` (used by paid cert entitlement-agrees) keeps Pro via a
 * Redis stale cache when the live billing row read fails. `getCurrentUserEntitlements`
 * instead fail-closes to free, which made TasksRoute render the upgrade
 * interstitial for a just-paid Pro user. Resolve with a fresh session, one
 * retry on `unavailable`, then the same Redis Pro cache billing/status trusts.
 */
export async function resolveTasksWorkspaceMountAccess(): Promise<boolean> {
  let entitlements = await getCurrentUserEntitlements({ session: 'fresh' });
  if (entitlements.canAccessTasksWorkspace) {
    return true;
  }

  if (entitlements.billingVerification !== 'unavailable') {
    return false;
  }

  // Transient billing read — retry once before consulting stale Pro cache.
  entitlements = await getCurrentUserEntitlements({ session: 'fresh' });
  if (entitlements.canAccessTasksWorkspace) {
    return true;
  }
  if (entitlements.billingVerification !== 'unavailable') {
    return false;
  }

  const userId = entitlements.userId;
  if (!userId) {
    return false;
  }

  const stale = await readCachedBillingStatus(userId);
  return stale?.payload.isPro === true;
}

export async function canAccessTasksWorkspace(): Promise<boolean> {
  const entitlements = await getCurrentUserEntitlements();
  return entitlements.canAccessTasksWorkspace;
}

export async function canGenerateReleasePlans(): Promise<boolean> {
  const entitlements = await getCurrentUserEntitlements();
  return entitlements.canGenerateReleasePlans;
}

async function throwTasksUpgradeRequired(
  code: TasksUpgradeRequiredCode,
  message: string,
  gate: 'canAccessTasksWorkspace' | 'canGenerateReleasePlans'
): Promise<never> {
  // Demand signal for server-action callers (chat panel, mutations).
  // Chat tools already log via locked stubs / fail-soft boundary.
  await logEntitlementDenial({
    gate,
    source: 'server-action',
    code,
    planRequired: getPlanDisplayName('pro'),
    message,
  });

  throw new TasksUpgradeRequiredError(code, message);
}

export async function requireTasksWorkspaceAccess(): Promise<void> {
  if (await canAccessTasksWorkspace()) {
    return;
  }

  await throwTasksUpgradeRequired(
    'TASKS_WORKSPACE_LOCKED',
    `Tasks requires an ${getPlanDisplayName('pro')} plan.`,
    'canAccessTasksWorkspace'
  );
}

export async function requireReleasePlanGenerationAccess(): Promise<void> {
  if (await canGenerateReleasePlans()) {
    return;
  }

  await throwTasksUpgradeRequired(
    'RELEASE_PLAN_LOCKED',
    `Release plans require an ${getPlanDisplayName('pro')} plan.`,
    'canGenerateReleasePlans'
  );
}
