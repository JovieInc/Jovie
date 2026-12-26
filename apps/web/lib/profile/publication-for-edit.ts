import 'server-only';

import {
  buildClaimVerificationRequest,
  isPublicationPending,
  readClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { generateProofCode } from '@/lib/claim/proof-code';
import { buildReachHold, UNKNOWN_CLAIM_REACH } from '@/lib/claim/reach-hold';

import { scheduleAfter } from '@/lib/next/schedule-after';

import { profilePublication, protectedArtistName } from './publication';

type PublicationInput = Parameters<typeof profilePublication>[0];
type Profile = NonNullable<PublicationInput['current']>;

export async function publicationForEdit(
  input: PublicationInput & {
    readonly displayName?: string;
    readonly editOnly?: boolean;
  }
) {
  const { current } = input;
  const settings = input.settings ?? current?.settings;
  if (current && input.displayName) {
    const hold = await renamedArtist(current, input.displayName, settings);
    if (hold) return hold;
  }
  if (input.editOnly) return {};
  return profilePublication(input);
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
