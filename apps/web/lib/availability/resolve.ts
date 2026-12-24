import { getProductCapability } from '@/data/product-truth/registry';
import {
  decideEntitlement,
  type EntitlementKey,
  type EntitlementVerdict,
  type ResolvedEntitlements,
} from '@/lib/entitlements/verdict';
import {
  AVAILABILITY_BASELINE,
  type AvailabilityBaseline,
  isGrandfathered,
} from './baseline';
import { isCoreDoor } from './core-doors';
import { type DoorKey, parseDoorKey } from './doors';
import { type CertificationLedger, UNCERTIFIED_LEDGER } from './ledger';

/**
 * Availability resolver (JOV-17788): the one function that decides whether a
 * user can see a door.
 *
 * - Launch/core routes (`./core-doors.ts`: sign-up, sign-in, checkout,
 *   billing) always resolve `available` (JOV-17792).
 * - Grandfathered doors (the committed baseline) resolve `available`,
 *   whatever the certification ledger says.
 * - Any other door resolves `hidden` unless the ledger certifies it. A ledger
 *   read failure also hides it.
 * - Unknown or malformed door keys fail closed (`hidden`), like
 *   `data/marketing/featureAvailability.ts`. A capability door is known only
 *   when `PRODUCT_CAPABILITIES` has the id.
 * - Entitlements apply on top: an available door the plan does not grant
 *   resolves `locked`. The resolver never grants a plan feature; with no
 *   entitlement context it only answers the visibility question.
 *
 * Availability is necessary, not sufficient: release flags and route guards
 * still gate the door after it resolves available.
 */

export type AvailabilityState = 'available' | 'hidden' | 'locked';

export type AvailabilityReason =
  | 'core'
  | 'grandfathered'
  | 'certified'
  | 'not-certified'
  | 'ledger-unavailable'
  | 'unknown-door'
  | 'entitlement-denied';

export interface AvailabilityEntitlementContext {
  readonly entitlements: ResolvedEntitlements;
  readonly key: EntitlementKey;
  readonly used?: number;
  readonly requested?: number;
}

export interface AvailabilityContext {
  readonly ledger?: CertificationLedger;
  readonly baseline?: AvailabilityBaseline;
  readonly entitlement?: AvailabilityEntitlementContext;
}

export interface AvailabilityDecision {
  readonly door: string;
  readonly state: AvailabilityState;
  readonly reason: AvailabilityReason;
  readonly entitlement?: EntitlementVerdict;
}

function isKnownDoor(door: string): door is DoorKey {
  const parsed = parseDoorKey(door);
  if (!parsed) return false;
  if (parsed.kind === 'capability') {
    return getProductCapability(parsed.id) !== null;
  }
  return true;
}

async function isCertified(
  ledger: CertificationLedger,
  door: DoorKey
): Promise<boolean | null> {
  try {
    return (await ledger.isCertified(door)) === true;
  } catch {
    return null;
  }
}

export async function resolveAvailability(
  door: string,
  ctx: AvailabilityContext = {}
): Promise<AvailabilityDecision> {
  if (!isKnownDoor(door)) {
    return { door, state: 'hidden', reason: 'unknown-door' };
  }

  let reason: AvailabilityReason;
  if (isCoreDoor(door)) {
    reason = 'core';
  } else if (isGrandfathered(door, ctx.baseline ?? AVAILABILITY_BASELINE)) {
    reason = 'grandfathered';
  } else {
    const certified = await isCertified(ctx.ledger ?? UNCERTIFIED_LEDGER, door);
    if (certified === null) {
      return { door, state: 'hidden', reason: 'ledger-unavailable' };
    }
    if (!certified) return { door, state: 'hidden', reason: 'not-certified' };
    reason = 'certified';
  }

  if (!ctx.entitlement) return { door, state: 'available', reason };

  const { entitlements, key, used, requested } = ctx.entitlement;
  const verdict = decideEntitlement(entitlements, key, { used, requested });
  if (!verdict.allowed) {
    return {
      door,
      state: 'locked',
      reason: 'entitlement-denied',
      entitlement: verdict,
    };
  }
  return { door, state: 'available', reason, entitlement: verdict };
}
