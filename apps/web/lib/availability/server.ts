import 'server-only';
import { type Flag, flag } from 'flags/next';
import { cache } from 'react';
import type { AvailabilitySnapshot, DoorKey } from './doors';
import { createAvailabilityProvider } from './provider';
import {
  type AvailabilityContext,
  type AvailabilityDecision,
  resolveAvailability,
} from './resolve';

/**
 * Server entry for door availability (JOV-17788). No caller reads it yet;
 * JOV-17787 switches surfaces over one at a time.
 */

const provider = createAvailabilityProvider();
const flagsByDoor = new Map<DoorKey, Flag<boolean>>();

/** A Vercel `flags` definition per door, decided by the availability provider. */
export function availabilityFlag(door: DoorKey): Flag<boolean> {
  const existing = flagsByDoor.get(door);
  if (existing) return existing;
  const definition = flag<boolean>({
    key: `availability.${door}`,
    defaultValue: false,
    description: `Availability of ${door} (grandfathered or certified)`,
    options: [
      { label: 'Hidden', value: false },
      { label: 'Available', value: true },
    ],
    async decide() {
      return (await provider.resolveBooleanEvaluation(door, false)).value;
    },
  });
  flagsByDoor.set(door, definition);
  return definition;
}

/** Request-deduplicated visibility decision (no entitlement context). */
export const getDoorAvailability = cache(
  (door: string): Promise<AvailabilityDecision> => resolveAvailability(door)
);

/** Full decision with entitlements applied on top. */
export function getAvailabilityDecision(
  door: string,
  ctx: AvailabilityContext
): Promise<AvailabilityDecision> {
  return resolveAvailability(door, ctx);
}

/**
 * Serializable visibility snapshot for client components, the availability
 * counterpart of `lib/flags/route-snapshots.ts`. A door missing from the
 * snapshot is hidden on the client (fail closed).
 */
export async function getAvailabilitySnapshot(
  doors: readonly string[]
): Promise<AvailabilitySnapshot> {
  const decisions = await Promise.all(doors.map(getDoorAvailability));
  return Object.fromEntries(
    decisions.map(decision => [decision.door, decision.state === 'available'])
  );
}
