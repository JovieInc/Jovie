import 'server-only';
import { countExpectedState } from '@/lib/observability/expected-state';

import { readCurrentCachedBillingStatus } from './billing-status-cache-generation';
import { logDeniedVerdict } from './demand-signal';
import { getPlanDisplayName } from './registry';
import { getCurrentUserEntitlements } from './server';
import { denialMessage } from './surfaces';
import { decideEntitlement, type EntitlementVerdict } from './verdict';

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

  // Only a snapshot no billing write has invalidated since it was read.
  const stale = await readCurrentCachedBillingStatus(userId);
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

function upgradeMessage(
  label: string,
  verb: 'requires' | 'require',
  verdict: Extract<EntitlementVerdict, { allowed: false }>
): string {
  if (!verdict.upgrade?.planId) return denialMessage(verdict);
  const plan = getPlanDisplayName(verdict.upgrade.planId);
  const article = /^[aeiou]/iu.test(plan) ? 'an' : 'a';
  return `${label} ${verb} ${article} ${plan} plan.`;
}

async function requireTasksGate(
  gate: 'canAccessTasksWorkspace' | 'canGenerateReleasePlans',
  code: TasksUpgradeRequiredCode,
  label: string,
  verb: 'requires' | 'require'
): Promise<void> {
  const entitlements = await getCurrentUserEntitlements();
  const verdict = decideEntitlement(entitlements, gate);
  if (verdict.allowed) return;

  // Demand signal for server-action callers (chat panel, mutations).
  // Chat tools already log via locked stubs / fail-soft boundary.
  await logDeniedVerdict(verdict, {
    surface: 'web',
    source: 'server-action',
    userId: entitlements.userId,
    plan: entitlements.plan,
  });

  if (verdict.code === 'ENTITLEMENT_REQUIRED') {
    countExpectedState('tasks.plan_locked');
  }
  throw new TasksUpgradeRequiredError(
    code,
    upgradeMessage(label, verb, verdict)
  );
}

export async function requireTasksWorkspaceAccess(): Promise<void> {
  await requireTasksGate(
    'canAccessTasksWorkspace',
    'TASKS_WORKSPACE_LOCKED',
    'Tasks',
    'requires'
  );
}

export async function requireReleasePlanGenerationAccess(): Promise<void> {
  await requireTasksGate(
    'canGenerateReleasePlans',
    'RELEASE_PLAN_LOCKED',
    'Release plans',
    'require'
  );
}
