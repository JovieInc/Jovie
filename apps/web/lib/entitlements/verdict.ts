/**
 * Entitlement verdict — the one decision every surface asks for.
 *
 * `decideEntitlement()` turns resolved entitlements (from
 * `getCurrentUserEntitlements()` or `resolveCreatorPlan()`) plus an optional
 * usage count into a typed verdict. Web routes, server actions, chat tools,
 * mobile chat, MCP, the CLI API and the actions platform all read the same
 * verdict; only the presentation differs (see `./surfaces.ts`).
 *
 * Doctrine: canon/ENTITLEMENTS.md. Error vocabulary is the canonical
 * Actions vocabulary in `@jovie/action-contracts` (ENTITLEMENT_REQUIRED,
 * QUOTA_EXHAUSTED, ENTITLEMENT_UNVERIFIED) so no surface invents a code.
 *
 * Client-safe: no `server-only` imports, no I/O. Logging a denial is the
 * caller's job via `logEntitlementDenial()` with `toDenialSignal()`.
 */

import {
  type BooleanEntitlement,
  ENTITLEMENT_REGISTRY,
  type NumericEntitlement,
  type PlanId,
} from './registry';

export type EntitlementKey = BooleanEntitlement | NumericEntitlement;

/** Paid plans in upgrade order. Trial is not purchasable, so never "required". */
const UPGRADE_ORDER: readonly Exclude<PlanId, 'free' | 'trial'>[] = [
  'pro',
  'max',
];

export type EntitlementDenialCode =
  | 'ENTITLEMENT_REQUIRED'
  | 'QUOTA_EXHAUSTED'
  | 'ENTITLEMENT_UNVERIFIED';

/** Minimal resolved shape; `UserEntitlements` and creator plans satisfy it. */
export type ResolvedEntitlements = Readonly<
  Partial<Record<BooleanEntitlement, boolean>> &
    Partial<Record<NumericEntitlement, number | null>> & {
      plan?: string | null;
      billingVerification?: string;
    }
>;

/**
 * What a gate decides on when billing cannot be read: Free's values, marked
 * unverified. Work inside Free's limits continues; anything past them is
 * ENTITLEMENT_UNVERIFIED (retry), never an upgrade pitch and never fail-open.
 */
export const UNVERIFIED_ENTITLEMENTS: ResolvedEntitlements = {
  ...ENTITLEMENT_REGISTRY.free.booleans,
  ...ENTITLEMENT_REGISTRY.free.limits,
  plan: 'free',
  billingVerification: 'unavailable',
};

export interface EntitlementUpgrade {
  /** False when no purchasable plan grants more (Max at its limit). */
  readonly eligible: boolean;
  /** Lowest purchasable plan that grants the feature or a higher limit. */
  readonly planId: Exclude<PlanId, 'free' | 'trial'> | null;
  /** Semantic route; adapters map it to a URL, native screen or CLI hint. */
  readonly routeRef: 'billing.upgrade' | null;
}

export type EntitlementVerdict =
  | {
      readonly allowed: true;
      readonly key: EntitlementKey;
      readonly used?: number;
      readonly limit?: number | null;
    }
  | {
      readonly allowed: false;
      readonly key: EntitlementKey;
      readonly code: EntitlementDenialCode;
      /** Billing read failed: retry, never pitch an upgrade to a maybe-payer. */
      readonly retryable: boolean;
      readonly used?: number;
      readonly limit?: number | null;
      readonly upgrade: EntitlementUpgrade | null;
    };

const NUMERIC_KEYS = new Set<string>(
  Object.keys(ENTITLEMENT_REGISTRY.free.limits)
);

export function isNumericEntitlement(
  key: EntitlementKey
): key is NumericEntitlement {
  return NUMERIC_KEYS.has(key);
}

function grants(
  planId: PlanId,
  key: EntitlementKey,
  beyond: number | null
): boolean {
  const entry = ENTITLEMENT_REGISTRY[planId];
  if (isNumericEntitlement(key)) {
    const limit = entry.limits[key];
    if (limit === null) {
      // null = unlimited for most limits, but "no access" for retouch.
      return (
        key !== 'aiRetouchDailyLimit' || entry.booleans.canAccessAiRetouching
      );
    }
    return beyond === null ? limit > 0 : limit > beyond;
  }
  return entry.booleans[key];
}

/**
 * Lowest purchasable plan that grants `key` (or a limit above `beyond`).
 * Derived from the registry so moving a feature between plans moves every
 * upgrade prompt with it.
 */
export function lowestPlanGranting(
  key: EntitlementKey,
  beyond: number | null = null
): Exclude<PlanId, 'free' | 'trial'> | null {
  return UPGRADE_ORDER.find(planId => grants(planId, key, beyond)) ?? null;
}

function upgradeFor(
  key: EntitlementKey,
  beyond: number | null
): EntitlementUpgrade {
  const planId = lowestPlanGranting(key, beyond);
  return {
    eligible: planId !== null,
    planId,
    routeRef: planId ? 'billing.upgrade' : null,
  };
}

export interface DecideOptions {
  /** Current usage for numeric limits (messages this week, contacts saved…). */
  readonly used?: number;
  /** Units the attempted action would add (default 1). */
  readonly requested?: number;
}

/**
 * Decide whether the resolved entitlements allow `key`.
 *
 * - Billing unverified: ENTITLEMENT_UNVERIFIED, retryable, no upgrade pitch.
 * - Boolean false: ENTITLEMENT_REQUIRED with the lowest plan that grants it.
 * - Numeric limit: null means unlimited (except retouch, where the boolean
 *   gate governs); `used + requested > limit` is QUOTA_EXHAUSTED with the
 *   lowest plan whose limit is higher, if any.
 */
export function decideEntitlement(
  entitlements: ResolvedEntitlements,
  key: EntitlementKey,
  options: DecideOptions = {}
): EntitlementVerdict {
  const used = options.used;
  const requested = options.requested ?? 1;

  if (isNumericEntitlement(key)) {
    const raw = entitlements[key];
    const limit = raw === undefined ? null : raw;
    const usage = used ?? 0;
    const blockedByAccess = key === 'aiRetouchDailyLimit' && limit === null;
    if (!blockedByAccess && (limit === null || usage + requested <= limit)) {
      return { allowed: true, key, used: usage, limit };
    }
    if (entitlements.billingVerification === 'unavailable') {
      return {
        allowed: false,
        key,
        code: 'ENTITLEMENT_UNVERIFIED',
        retryable: true,
        used: usage,
        limit,
        upgrade: null,
      };
    }
    return {
      allowed: false,
      key,
      code: blockedByAccess ? 'ENTITLEMENT_REQUIRED' : 'QUOTA_EXHAUSTED',
      retryable: false,
      used: usage,
      limit,
      upgrade: upgradeFor(key, blockedByAccess ? null : limit),
    };
  }

  if (entitlements[key] === true) {
    return { allowed: true, key };
  }
  if (entitlements.billingVerification === 'unavailable') {
    return {
      allowed: false,
      key,
      code: 'ENTITLEMENT_UNVERIFIED',
      retryable: true,
      upgrade: null,
    };
  }
  return {
    allowed: false,
    key,
    code: 'ENTITLEMENT_REQUIRED',
    retryable: false,
    upgrade: upgradeFor(key, null),
  };
}

export type EntitlementSurface =
  | 'web'
  | 'api'
  | 'chat'
  | 'mobile-chat'
  | 'mcp'
  | 'cli'
  | 'ios'
  | 'email'
  | 'public-profile';

/**
 * Shape for `logEntitlementDenial()` / the `entitlement_denial` event, so
 * every denial on every surface lands in one stream Summer can read
 * (key, surface, plan needed, usage against limit).
 */
export function toDenialSignal(
  verdict: Extract<EntitlementVerdict, { allowed: false }>,
  context: {
    readonly surface: EntitlementSurface;
    readonly userId?: string | null;
    readonly toolName?: string;
    readonly plan?: string | null;
  }
) {
  return {
    gate: verdict.key,
    surface: context.surface,
    code: verdict.code,
    planRequired: verdict.upgrade?.planId ?? null,
    currentPlan: context.plan ?? null,
    used: verdict.used ?? null,
    limit: verdict.limit ?? null,
    userId: context.userId ?? null,
    toolName: context.toolName,
  } as const;
}
