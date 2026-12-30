import 'server-only';

import type { DbOrTransaction } from '@/lib/db';
import type { GoldenPathAdmissionReason } from '@/lib/waitlist/golden-path-admission';
import {
  getWaitlistSettings,
  tryReserveAutoAcceptSlot,
  type WaitlistGateSettings,
} from '@/lib/waitlist/settings';
import { readSupportLoadCapacity } from '@/lib/waitlist/support-load.server';

export interface DailyPlaceResult {
  /** Why nobody can be let in right now; null when this artist can be. */
  readonly hold: GoldenPathAdmissionReason | null;
  /** True when one of today's places was used, so a failure must return it. */
  readonly reserved: boolean;
}

/**
 * First come, first served until the day's places run out. Our own accounts
 * don't use a place, so testing never costs an artist theirs, but they still
 * stop when automatic admission is off or paused for open bug reports.
 */
export async function takeDailyPlace(
  tx: DbOrTransaction,
  settings: WaitlistGateSettings,
  options: { readonly usesPlace: boolean }
): Promise<DailyPlaceResult> {
  const isOff =
    !settings.autoAcceptEnabled || settings.autoAcceptDailyLimit <= 0;
  const capacity = await readSupportLoadCapacity(settings);
  if (!isOff && capacity.band === 'hold') {
    return { hold: 'hold_support_load', reserved: false };
  }
  if (!options.usesPlace) {
    return {
      hold: isOff ? 'hold_auto_accept_disabled' : null,
      reserved: false,
    };
  }

  const reservation = await tryReserveAutoAcceptSlot(tx, capacity);
  if (reservation.shouldAutoAccept) return { hold: null, reserved: true };
  return {
    hold:
      reservation.reason === 'auto_accept_disabled'
        ? 'hold_auto_accept_disabled'
        : 'hold_capacity_full',
    reserved: false,
  };
}

/**
 * When places open again, if today's are all used. Null while some are left,
 * and null when admission is off or paused, because then a new day alone
 * doesn't open any.
 */
export async function readPlacesOpenAt(): Promise<Date | null> {
  const settings = await getWaitlistSettings();
  if (!settings.autoAcceptEnabled) return null;
  const capacity = await readSupportLoadCapacity(settings);
  if (capacity.dailyLimit <= 0 || capacity.remaining > 0) return null;
  return settings.autoAcceptResetsAt;
}
