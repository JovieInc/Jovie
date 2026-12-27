import { UNKNOWN_CLAIM_REACH } from '@/lib/claim/reach-hold';
import type { ClaimedOnboardingState } from './claimed-state';

// Only the anonymous chat request carries the signed test passage. Preserve
// its server-confirmed approval case through the authenticated handoff. This
// can only require proof, never grant publication or claim an identity.
async function isApprovalFixture(id: string) {
  const target = process.env.VERCEL_ENV;
  if (target !== 'development' && target !== 'preview') return false;
  const { SHARED_E2E_ARTIST_POOL } = await import(
    '@/lib/synthetic/prodcert-artist-fixture'
  );
  return SHARED_E2E_ARTIST_POOL.some(artist => artist.spotifyId === id);
}

async function withinClaimBudget<T>(
  lookup: (signal: AbortSignal) => Promise<T>
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    return await Promise.race([
      lookup(controller.signal),
      new Promise<undefined>(resolve =>
        controller.signal.addEventListener('abort', () => resolve(undefined), {
          once: true,
        })
      ),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function checkSignupName(name: string) {
  return withinClaimBudget(async signal => {
    const { protectedArtistName } = await import('@/lib/profile/publication');
    return protectedArtistName(name, signal);
  });
}

export async function resolveSignupArtist(state: ClaimedOnboardingState) {
  const artist = state.artist;
  if (!artist) {
    const verification =
      state.profileDraft?.activeRole === 'artist' && state.scratchName
        ? await checkSignupName(state.scratchName)
        : null;
    return {
      state,
      verification: verification ?? null,
      heldName: verification === undefined ? state.scratchName : null,
      matchedArtist: null,
    };
  }
  const { lookupArtistReach } = await import(
    '@/lib/claim/claim-verification.server'
  );
  const { followers: count, name } =
    artist.approvalFixture && (await isApprovalFixture(artist.id))
      ? { followers: 75_000, name: artist.name }
      : ((await withinClaimBudget(signal =>
          lookupArtistReach(artist.id, signal)
        )) ?? { followers: null, name: null });
  const followers =
    count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null;
  const artistName = name ?? artist.name;
  return {
    state: { ...state, artist: null },
    heldName: null,
    matchedArtist: { ...artist, name: artistName, followers },
    verification: {
      spotifyArtistId: artist.id,
      artistName,
      reach: followers ?? UNKNOWN_CLAIM_REACH,
    },
  };
}
