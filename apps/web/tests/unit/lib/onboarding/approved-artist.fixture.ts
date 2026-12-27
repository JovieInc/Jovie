import {
  buildClaimVerificationRequest,
  decideClaimVerificationRecord,
} from '@/lib/claim/claim-verification';

export function approvedArtist(linked: boolean) {
  const artist = {
    id: 'spotify_signal',
    name: 'Signal Moon',
    url: 'https://open.spotify.com/artist/spotify_signal',
    followers: 75000,
    genres: [],
  };
  const pending = buildClaimVerificationRequest({
    spotifyArtistId: artist.id,
    artistName: artist.name,
    reach: artist.followers,
    paid: false,
    proofOnly: true,
    proofCode: 'JOV-EXAMPLE',
    now: new Date(),
  });
  const verified = decideClaimVerificationRecord(pending, {
    decision: 'approve',
    decidedAt: new Date(),
    decidedBy: null,
  });
  const profile = {
    id: 'profile_verified',
    userId: 'user_1',
    isClaimed: true,
    isPublic: true,
    spotifyId: linked ? artist.id : null,
    settings: { claimVerification: verified },
  };
  return { artist, profile };
}
