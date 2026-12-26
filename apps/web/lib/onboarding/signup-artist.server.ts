import { UNKNOWN_CLAIM_REACH } from '@/lib/claim/reach-hold';
import type { ClaimedOnboardingState } from './claimed-state';

// Only the anonymous chat request carries the signed test passage. Preserve
// its server-confirmed approval case through the authenticated handoff. This
// can only require proof, never grant publication or claim an identity.
async function isApprovalFixture(id: string) {
  const target = process.env.VERCEL_ENV;
  if (
    target !== 'preview' &&
    !(
      target === 'development' &&
      process.env.CI === 'true' &&
      process.env.E2E_TEST_MODE === '1'
    )
  )
    return false;
  const { SHARED_E2E_ARTIST_POOL } = await import(
    '@/lib/synthetic/prodcert-artist-fixture'
  );
  return SHARED_E2E_ARTIST_POOL.some(artist => artist.spotifyId === id);
}

// Never use the artist's supplied follower count to decide publication.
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
  const { followers: count, name } =
    artist.approvalFixture && (await isApprovalFixture(artist.id))
      ? { followers: 75_000, name: artist.name }
      : await lookupArtistReach(artist.id);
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
