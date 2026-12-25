import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';

// Reserved for the loopback test-auth session used by the dashboard walk.
export const PENDING_ARTIST_ID = '00000000-0000-4000-8000-000000017827';

export function testArtistVisibility(userId: string, now: Date) {
  if (userId !== PENDING_ARTIST_ID) return { isPublic: true, settings: {} };
  return {
    isPublic: false,
    settings: withClaimVerification(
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
    ),
  };
}
