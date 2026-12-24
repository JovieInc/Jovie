/**
 * Fixed ownership-recovery copy, shared by the script bank and the step that
 * shows it, so /start recognizes a blocked artist without loading the bank.
 */
export const OWNERSHIP_CONFLICT_TEXT =
  'This artist already has a Jovie profile. Sign in with the original account or use the verified profile claim flow.';

export const ACCOUNT_ARTIST_CONFLICT_TEXT =
  'This account is already linked to a different Spotify artist. Continue with that artist, or sign out to set up a separate account.';

export function isOwnershipConflictText(text: string): boolean {
  return (
    text === OWNERSHIP_CONFLICT_TEXT || text === ACCOUNT_ARTIST_CONFLICT_TEXT
  );
}
