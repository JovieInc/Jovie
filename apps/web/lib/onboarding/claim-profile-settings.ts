import { z } from 'zod';
import {
  buildClaimVerificationRequest,
  readClaimVerification,
  requiresClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { generateProofCode } from '@/lib/claim/proof-code';
import {
  buildReachHold,
  isUnknownClaimReach,
  signupMatch,
  UNKNOWN_CLAIM_REACH,
} from '@/lib/claim/reach-hold';
import type { creatorProfiles } from '@/lib/db/schema/profiles';
import type { MusicFetchArtistResult } from '@/lib/dsp-enrichment/providers/musicfetch';
import type { ClaimedOnboardingState } from '@/lib/onboarding/claimed-state';

type CreatorProfile = typeof creatorProfiles.$inferSelect;

const MAX_IMPORTED_BIO_LENGTH = 2_000;

export interface HeldClaimVerification {
  readonly spotifyArtistId: string;
  readonly artistName: string | null;
  readonly reach: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildOnboardingSettings(
  existingSettings: unknown,
  state: ClaimedOnboardingState,
  conversationId: string,
  claimedAt: Date,
  verification: HeldClaimVerification | null,
  unproven: boolean
): Record<string, unknown> {
  const base = isRecord(existingSettings) ? existingSettings : {};
  const onboarding = isRecord(base.onboarding) ? base.onboarding : {};
  const next: Record<string, unknown> = {
    ...base,
    onboarding: {
      ...onboarding,
      claimedConversationId: conversationId,
      claimedAt: claimedAt.toISOString(),
      selectedSpotifyArtistId:
        state.artist?.id ?? verification?.spotifyArtistId ?? null,
      selectedSpotifyArtistName:
        state.artist?.name ?? verification?.artistName ?? null,
      ...(state.catalogPreview ? { catalogPreview: state.catalogPreview } : {}),
      socialLinks: [...state.socialLinks],
      interviewSignalCount: state.interviewSignals.length,
      profileDraft: state.profileDraft ?? null,
    },
  };
  if (!verification) return next;
  const existing = readClaimVerification(base);
  if (
    existing &&
    (existing.spotifyArtistId === verification.spotifyArtistId ||
      existing.paidAt !== null ||
      existing.status === 'pending_verification' ||
      existing.status === 'awaiting_payment')
  )
    return next;
  if (unproven) {
    const unknown = isUnknownClaimReach(verification.reach);
    next.signupMatch = {
      id: verification.spotifyArtistId,
      followers: unknown ? null : verification.reach,
    };
    if (unknown)
      return withClaimVerification(
        next,
        buildReachHold({
          ...verification,
          paid: false,
          proofOnly: true,
          proofCode: generateProofCode(),
          now: claimedAt,
        })
      );
    if (!requiresClaimVerification(verification.reach)) return next;
  }
  return withClaimVerification(
    next,
    buildClaimVerificationRequest({
      spotifyArtistId: verification.spotifyArtistId,
      artistName: verification.artistName,
      reach: verification.reach,
      paid: false,
      proofOnly: unproven,
      proofCode: unproven ? generateProofCode() : undefined,
      now: claimedAt,
    })
  );
}

function cleanImportedBio(bio: string | null | undefined): string | null {
  const cleaned = bio?.trim().replaceAll(/\s+/g, ' ') ?? '';
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_IMPORTED_BIO_LENGTH);
}

function cleanSpotifyAvatarUrl(
  imageUrl: string | null | undefined
): string | null {
  const cleaned = imageUrl?.trim();
  if (!cleaned) return null;

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') return null;
    if (
      parsed.hostname === 'i.scdn.co' ||
      parsed.hostname.endsWith('.scdn.co')
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

export function buildImportedProfileFields({
  existingProfile,
  state,
  musicFetch,
}: {
  readonly musicFetch: MusicFetchArtistResult | null;
  readonly existingProfile: CreatorProfile | null;
  readonly state: ClaimedOnboardingState;
}): Record<string, unknown> {
  if (!state.artist) return {};

  const importedBio = cleanImportedBio(musicFetch?.bio);
  const importedAvatarUrl =
    cleanSpotifyAvatarUrl(state.artist.imageUrl) ??
    cleanSpotifyAvatarUrl(musicFetch?.image?.url);

  return {
    avatarUrl:
      existingProfile?.avatarLockedByUser && existingProfile.avatarUrl
        ? existingProfile.avatarUrl
        : (importedAvatarUrl ?? existingProfile?.avatarUrl ?? null),
    ...(importedBio && !existingProfile?.bio ? { bio: importedBio } : {}),
    spotifyId: state.artist.id,
    spotifyUrl: state.artist.url,
    spotifyFollowers: state.artist.followers,
    spotifyPopularity: state.artist.popularity,
    genres: [...state.artist.genres],
  };
}

// This receipt is private profile data, never an identity or publication grant.
const privateCatalogSchema = z.object({
  artistId: z.string().min(1),
  startedAt: z.number().finite(),
  status: z.enum(['pending', 'complete']),
  fields: z.object({
    avatarUrl: z.string().nullish(),
    spotifyUrl: z.string().nullish(),
    genres: z.array(z.string()).nullish(),
    displayName: z.string().nullish(),
    spotifyFollowers: z.number().nullish(),
    spotifyPopularity: z.number().nullish(),
  }),
});
type PrivateCatalog = z.infer<typeof privateCatalogSchema>;

export function privateCatalog(settings: unknown): PrivateCatalog | null {
  if (!isRecord(settings) || !settings.privateCatalog) return null;
  const parsed = privateCatalogSchema.safeParse(settings.privateCatalog);
  return parsed.success ? parsed.data : null;
}

export function pendingPrivateArtist(settings: unknown) {
  const proof = readClaimVerification(settings);
  const match = signupMatch(settings);
  if (
    !proof &&
    match?.eligible &&
    isRecord(settings) &&
    isRecord(settings.onboarding) &&
    settings.onboarding.selectedSpotifyArtistId === match.id
  )
    return { spotifyArtistId: match.id, artistName: null };
  return proof?.proofOnly &&
    !('decisionLease' in proof) &&
    proof.status === 'pending_verification' &&
    isRecord(settings) &&
    isRecord(settings.onboarding) &&
    settings.onboarding.selectedSpotifyArtistId === proof.spotifyArtistId
    ? proof
    : null;
}

export function privateMatchFields(
  current: CreatorProfile | null,
  artist: NonNullable<ClaimedOnboardingState['artist']>
): PrivateCatalog['fields'] {
  const avatar = cleanSpotifyAvatarUrl(artist.imageUrl);
  return {
    ...(!current?.displayNameLocked &&
    (!current?.displayName ||
      current.displayName === current.username ||
      current.displayName === artist.name)
      ? { displayName: artist.name }
      : {}),
    ...(!current?.avatarUrl && !current?.avatarLockedByUser && avatar
      ? { avatarUrl: avatar }
      : {}),
    ...(!current?.spotifyUrl
      ? {
          spotifyUrl:
            'https://open.spotify.com/artist/' + encodeURIComponent(artist.id),
        }
      : {}),
    ...(!current?.genres?.length && artist.genres.length
      ? { genres: [...artist.genres] }
      : {}),
    ...(current?.spotifyFollowers == null && artist.followers != null
      ? { spotifyFollowers: artist.followers }
      : {}),
    ...(current?.spotifyPopularity == null && artist.popularity != null
      ? { spotifyPopularity: artist.popularity }
      : {}),
  };
}

export function removePrivateMatchFields(
  profile: CreatorProfile,
  receipt: PrivateCatalog
) {
  const clear: PrivateCatalog['fields'] = {};
  for (const key of [
    'avatarUrl',
    'spotifyUrl',
    'genres',
    'displayName',
    'spotifyFollowers',
    'spotifyPopularity',
  ] as const) {
    if (key === 'avatarUrl' && profile.avatarLockedByUser) continue;
    if (key === 'displayName' && profile.displayNameLocked) continue;
    if (
      receipt.fields[key] != null &&
      JSON.stringify(profile[key]) === JSON.stringify(receipt.fields[key])
    )
      clear[key] = null;
  }
  if (clear.displayName === null) clear.displayName = profile.username;
  return clear;
}

// A selection seeds this account, but never assigns the unique Spotify id.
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
