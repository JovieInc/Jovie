import { UNKNOWN_CLAIM_REACH } from '@/lib/claim/reach-hold';
import type { ClaimedOnboardingState } from './claimed-state';
// Ignore counts from conversation history, including a reported zero.
export async function resolveSignupArtist(state: ClaimedOnboardingState) {
  const artist = state.artist;
  if (!artist) {
    const { protectedArtistName } = await import('@/lib/profile/publication');
    const verification =
      state.profileDraft?.activeRole === 'artist' && state.scratchName
        ? await protectedArtistName(state.scratchName)
        : null;
    return { state, verification, matchedArtist: null };
  }
  const { lookupArtistReach } = await import(
    '@/lib/claim/claim-verification.server'
  );
  const { followers: count, name } = await lookupArtistReach(artist.id);
  const followers =
    count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null;
  const artistName = name ?? artist.name;
  return {
    state: { ...state, artist: null },
    matchedArtist: { ...artist, name: artistName, followers },
    verification: {
      spotifyArtistId: artist.id,
      artistName,
      reach: followers ?? UNKNOWN_CLAIM_REACH,
    },
  };
}
