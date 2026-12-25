import { PENDING_ARTIST_ID } from '@/lib/app-shell/e2e-dashboard-profile';
import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { profilePublication } from '@/lib/profile/publication';

export async function testArtistVisibility(userId: string, now: Date) {
  const settings =
    userId === PENDING_ARTIST_ID
      ? withClaimVerification(
          {},
          buildClaimVerificationRequest({
            spotifyArtistId: 'e2e',
            artistName: 'Ivo Lindqvist',
            reach: 900,
            paid: false,
            proofOnly: true,
            proofCode: 'fixture',
            now,
          })
        )
      : {};
  // Synthetic profiles have no persisted row. Use the same insert decision
  // as a fresh claim, with the proof record as the source of visibility.
  return {
    settings,
    ...(await profilePublication({ current: null, settings })),
  };
}
