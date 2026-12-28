/** What this browser remembers about a fan's alerts, readable without any app code. */

/** Contacts the fan already used, kept so a return visit can look up its status. */
export const NOTIFICATION_CONTACTS_KEY = 'jovie:notification-contacts';

/** Read-only receipt of a sign-up whose email link has not been used yet. */
export const fanConfirmationKey = (artistId: string) =>
  `fan-confirmation:${artistId}`;

/**
 * False only when nothing was ever saved here, so a first-time fan can be
 * offered alerts without loading the sign-up code or asking the server.
 */
export function hasAlertMemory(artistId: string): boolean {
  try {
    return Boolean(
      globalThis.localStorage.getItem(NOTIFICATION_CONTACTS_KEY) ||
        globalThis.sessionStorage.getItem(fanConfirmationKey(artistId))
    );
  } catch {
    return false;
  }
}
