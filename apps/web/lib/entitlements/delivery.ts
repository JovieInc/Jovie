import type { BooleanEntitlement } from '@/lib/entitlements/registry';
import { denyAudienceEffect } from '@/lib/outbound/audience-effect-policy';

/**
 * A plan can include a feature whose delivery is switched off for everyone:
 * the entitlement says who gets it, not whether it runs. Anything that sells a
 * plan asks here first. Each entry reads the switch the sender itself obeys,
 * so opening the switch is the only step that lets the promise back in.
 */
const DELIVERY_SWITCHES: Partial<Record<BooleanEntitlement, () => boolean>> = {
  // Release emails need both: the schedule cron queues, the send cron sends.
  canSendNotifications: () =>
    denyAudienceEffect('audience.delivery.schedule').dispatchAllowed &&
    denyAudienceEffect('audience.bulk.send').dispatchAllowed,
};

export function isSwitchedOff(entitlement: BooleanEntitlement): boolean {
  return DELIVERY_SWITCHES[entitlement]?.() === false;
}

/** Every entitlement that has a delivery switch, whether open or closed. */
export const SWITCHED_ENTITLEMENTS = Object.keys(
  DELIVERY_SWITCHES
) as readonly BooleanEntitlement[];
