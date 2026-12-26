import 'server-only';

import {
  buildClaimVerificationRequest,
  isPublicationPending,
  readClaimVerification,
  requiresClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { generateProofCode } from '@/lib/claim/proof-code';
import {
  buildReachHold,
  signupMatch,
  UNKNOWN_CLAIM_REACH,
} from '@/lib/claim/reach-hold';
import type { DbOrTransaction } from '@/lib/db';
import { scheduleAfter } from '@/lib/next/schedule-after';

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
  readonly displayName?: string;
  readonly editOnly?: boolean;
  readonly settings?: unknown;
  readonly userId?: string;
  readonly tx?: DbOrTransaction;
  readonly proofRequired?: boolean;
  readonly ownerRequest?: boolean;
  readonly eligible?: boolean;
}): Promise<{ isPublic?: boolean; settings?: Record<string, unknown> }> {
  const { current } = input;
  const settings = input.settings ?? current?.settings;
  if (current && input.displayName) {
    const hold = await renamedArtist(current, input.displayName, settings);
    if (hold) return hold;
  }
  if (input.editOnly) return {};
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
    if (input.proofRequired !== undefined)
      return { isPublic: !input.proofRequired };
    const { requiresProofBeforePublic } = await import(
      '@/lib/waitlist/golden-path-admission.server'
    );
    if (await requiresProofBeforePublic(userId, input.tx))
      return { isPublic: false };
  }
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
export async function protectedArtistName(name: string) {
  const key = artistKey(name);
  if (!key) return null;
  const { spotifyClient } = await import('@/lib/spotify');
  const results = await spotifyClient.searchArtists(
    artistWords(name).replace(/^official\s*|\s*official$/g, '') || key,
    10
  );
  const matches = results.filter(row => artistKey(row.name) === key);
  const artist =
    matches.find(row => requiresClaimVerification(row.followerCount)) ??
    matches.find(row => !row.followerCount);
  if (!artist) return null;
  const reach =
    artist.followerCount ||
    (
      await import('@/lib/claim/claim-verification.server').then(m =>
        m.lookupArtistReach(artist.spotifyId)
      )
    ).followers;
  if (reach !== null && !requiresClaimVerification(reach)) return null;
  return {
    spotifyArtistId: artist.spotifyId,
    artistName: artist.name,
    reach: reach ?? UNKNOWN_CLAIM_REACH,
  };
}

async function renamedArtist(
  current: Profile,
  displayName: string,
  settings: unknown
) {
  if (
    current.creatorType !== 'artist' ||
    current.displayName === displayName ||
    isPublicationPending(settings)
  )
    return null;
  const artist = await protectedArtistName(displayName);
  if (!artist) return null;
  const proof = readClaimVerification(settings);
  if (
    proof?.spotifyArtistId === artist.spotifyArtistId &&
    proof.status === 'verified'
  )
    return null;
  if (proof?.status === 'disputed')
    throw new Error('Disputed profile is frozen');
  const input = {
    ...artist,
    proofOnly: true,
    proofCode: generateProofCode(),
    paid: false,
    now: new Date(),
  };
  const record =
    artist.reach === UNKNOWN_CLAIM_REACH
      ? buildReachHold(input)
      : buildClaimVerificationRequest(input);
  if (current.id) {
    const profileId = current.id;
    scheduleAfter(async () => {
      const { requestClaimVerification } = await import(
        '@/lib/claim/claim-verification.server'
      );
      await requestClaimVerification({
        ...input,
        profileId,
        expectedRequest: record.requestedAt,
      });
    });
  }
  const next = withClaimVerification(settings, record);
  if (artist.reach === UNKNOWN_CLAIM_REACH)
    next.signupMatch = { id: artist.spotifyArtistId, followers: null };
  return { isPublic: false, settings: next };
}
