import { isSwitchedOff } from '@/lib/entitlements/delivery';

/**
 * How many fans asked to hear from this artist, and what that can't do today.
 * Without it the chat can't tell "nobody joined" from "nobody told me", and
 * made up a mailing list (JOV-18728). The limit reads the sender's own switch,
 * so it goes away by itself once alerts go out.
 */
export function alertFansLine(
  alertFans: number | null | undefined,
  sendingIsOff = isSwitchedOff('canSendNotifications')
): string {
  const total =
    alertFans === null || alertFans === undefined
      ? 'Not measured'
      : alertFans.toLocaleString('en-US');
  const limit = sendingIsOff
    ? " Jovie doesn't send them anything yet, so never promise a fan a message, a reminder or an alert on the day."
    : '';
  return `${total}. Fans turn alerts on from the Jovie profile, and that is the only fan list Jovie knows about.${limit}`;
}
