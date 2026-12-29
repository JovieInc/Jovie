import { firstPublication } from '@/lib/email/first-publication';
import 'server-only';

import {
  isPublicationPending,
  readClaimVerification,
  readNameHold,
  requiresClaimVerification,
} from '@/lib/claim/claim-verification';

import { signupMatch, UNKNOWN_CLAIM_REACH } from '@/lib/claim/reach-hold';
import type { DbOrTransaction } from '@/lib/db';

interface Profile {
  readonly id?: string;
  readonly creatorType?: string;
  readonly displayName?: string | null;
  readonly isPublic?: boolean | null;
  readonly ownerPublicationChoice?: boolean | null;
  readonly settings?: unknown;
  readonly spotifyId?: string | null;
  readonly spotifyFollowers?: number | null;
  readonly userId?: string | null;
}

/** Both a linked artist and a selection held back from the catalog count. */
function selectedArtist(settings: unknown): string | null {
  const value = (
    settings as { onboarding?: { selectedSpotifyArtistId?: unknown } } | null
  )?.onboarding?.selectedSpotifyArtistId;
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The only positive creator visibility write. An omitted field preserves the
 * current visibility on update. Inserts always supply a value (DB default true).
 * Pass the settings being committed on verification and the locked row on retry.
 */
export async function profilePublication(input: {
  readonly current: Profile | null;

  readonly settings?: unknown;
  readonly userId?: string;
  readonly tx?: DbOrTransaction;
  readonly proofRequired?: boolean;
  readonly ownerRequest?: boolean;
  readonly eligible?: boolean;
}): Promise<{ isPublic?: boolean; settings?: Record<string, unknown> }> {
  const { current } = input;
  const settings = input.settings ?? current?.settings;
  if (readNameHold(settings)) return { isPublic: false };
  const match = signupMatch(settings);
  const proof = readClaimVerification(settings);
  const verifiedMatch =
    proof?.status === 'verified' && proof.spotifyArtistId === match?.id;
  if (
    match &&
    !verifiedMatch &&
    (!match.eligible || isPublicationPending(settings))
  )
    return { isPublic: false };
  if (current?.isPublic) return {};
  if (!input.ownerRequest && current?.ownerPublicationChoice != null) return {};
  if (input.eligible === false) return { isPublic: false };

  if (isPublicationPending(settings)) {
    return { isPublic: false };
  }

  const artist =
    current?.spotifyId ??
    selectedArtist(settings) ??
    selectedArtist(current?.settings) ??
    proof?.spotifyArtistId;
  const verified =
    proof?.status === 'verified' && proof.spotifyArtistId === artist;
  const userId = input.userId ?? current?.userId;
  if (
    artist &&
    !verified &&
    userId &&
    !(match?.eligible && artist === match.id && !current?.spotifyId)
  ) {
    if (requiresClaimVerification(current?.spotifyFollowers))
      return { isPublic: false };
    if (input.proofRequired) return { isPublic: false };
    if (input.proofRequired === undefined) {
      const { requiresProofBeforePublic } = await import(
        '@/lib/waitlist/golden-path-admission.server'
      );
      if (await requiresProofBeforePublic(userId, input.tx))
        return { isPublic: false };
    }
  }
  if (current?.id && userId && !proof && current.ownerPublicationChoice == null)
    firstPublication(current.id, userId);
  return { isPublic: true };
}

// Fold common Cyrillic, Greek and digit substitutions before matching. Ignore
// presentation differences, but never substring-match another artist.
const doubles: Record<string, string> = {
  а: 'a',
  α: 'a',
  в: 'b',
  β: 'b',
  с: 'c',
  ϲ: 'c',
  ԁ: 'd',
  е: 'e',
  ε: 'e',
  ғ: 'f',
  һ: 'h',
  н: 'h',
  і: 'i',
  ι: 'i',
  ı: 'i',
  ј: 'j',
  κ: 'k',
  к: 'k',
  ӏ: 'l',
  м: 'm',
  μ: 'm',
  ո: 'n',
  о: 'o',
  ο: 'o',
  р: 'p',
  ρ: 'p',
  ѕ: 's',
  т: 't',
  τ: 't',
  υ: 'u',
  ν: 'v',
  х: 'x',
  χ: 'x',
  у: 'y',
  ү: 'y',
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '5': 's',
};
function artistWords(name: string) {
  return Array.from(
    name
      .normalize('NFKD')
      .toLowerCase()
      .replaceAll(/\p{M}|\p{Cf}/gu, ''),
    c => doubles[c] ?? c
  )
    .join('')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
function artistKey(name: string) {
  return artistWords(name)
    .replaceAll(' ', '')
    .replace(/^official|official$/g, '');
}
export async function protectedArtistName(name: string, signal?: AbortSignal) {
  const key = artistKey(name);
  if (!key) return null;
  const { spotifyClient } = await import('@/lib/spotify');
  const results = await spotifyClient.searchArtists(
    artistWords(name).replace(/^official\s*|\s*official$/g, '') || key,
    10,
    0,
    { signal }
  );
  const matches = results.filter(row => artistKey(row.name) === key);
  const artist =
    matches.find(row => requiresClaimVerification(row.followerCount)) ??
    matches.find(row => !row.followerCount);
  if (!artist) return null;
  const reach =
    artist.followerCount ||
    (
      await import('@/lib/claim/artist-reach.server').then(m =>
        m.lookupArtistReach(artist.spotifyId, signal)
      )
    ).followers;
  if (reach !== null && !requiresClaimVerification(reach)) return null;
  return {
    spotifyArtistId: artist.spotifyId,
    artistName: artist.name,
    reach: reach ?? UNKNOWN_CLAIM_REACH,
  };
}
