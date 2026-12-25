import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import {
  type ArtistProofStage,
  activeProofCode,
  artistProofStage,
  withMoreProofRequested,
  withNewProofCode,
  withProofSent,
} from './artist-proof';
import { persistClaimChange } from './claim-record-store.server';
import {
  type ClaimVerificationRecord,
  type ProofPlace,
  readClaimVerification,
} from './claim-verification';
import { generateProofCode } from './proof-code';

const ACTOR_ID = 'artist-proof';

export interface ArtistProof {
  readonly profileId: string;
  readonly handle: string;
  readonly record: ClaimVerificationRecord;
  readonly stage: ArtistProofStage;
}

/** The signed-in artist's own claim: the undecided one first, then the newest. */
export async function readArtistProof(
  appUserId: string
): Promise<ArtistProof | null> {
  const rows = await db
    .select({
      profileId: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, appUserId));
  const claims = rows.flatMap(({ settings, ...row }) => {
    const record = readClaimVerification(settings);
    const stage = artistProofStage(record);
    return record && stage ? [{ ...row, record, stage }] : [];
  });
  const undecided = ({ record }: ArtistProof) =>
    Number(record.status === 'pending_verification');
  const claim = claims.sort(
    (a, b) =>
      undecided(b) - undecided(a) ||
      b.record.requestedAt.localeCompare(a.record.requestedAt)
  )[0];
  const refundId = claim?.record.refundId;
  if (claim?.stage === 'not_confirmed' && refundId) {
    const { readClaimRefundStatus } = await import(
      '@/lib/stripe/claim-rejection-refund'
    );
    if ((await readClaimRefundStatus(refundId)) !== 'succeeded') {
      // The status screen uses the presence of this ID as confirmation.
      return { ...claim, record: { ...claim.record, refundId: null } };
    }
  }
  return claim ?? null;
}

type ProofChange = (
  record: ClaimVerificationRecord
) => ClaimVerificationRecord | null;

async function changeProof(
  proof: Pick<ArtistProof, 'profileId' | 'record'>,
  change: ProofChange,
  expectedUserId?: string
): Promise<boolean> {
  const saved = await persistClaimChange({
    profileId: proof.profileId,
    expected: proof.record,
    expectedUserId,
    actorId: ACTOR_ID,
    change,
  });
  if (!saved?.transitioned) return false;
  try {
    const { fileCurrentClaimCard } = await import(
      './claim-verification.server'
    );
    await fileCurrentClaimCard({
      profileId: proof.profileId,
      handle: saved.handle,
      record: saved.record,
    });
  } catch (error) {
    // The change is saved; only the reviewer's card is behind it.
    await captureError('Claim card did not show the artist proof', error, {
      route: 'lib/claim/artist-proof.server',
      profileId: proof.profileId,
    });
  }
  return true;
}

async function changeOwnClaim(
  appUserId: string,
  change: ProofChange
): Promise<boolean> {
  const proof = await readArtistProof(appUserId);
  return proof ? changeProof(proof, change, appUserId) : false;
}

/** Issues a code when the artist has none to use. Never cancels sent proof. */
export function issueArtistProofCode(
  appUserId: string,
  now = new Date()
): Promise<boolean> {
  return changeOwnClaim(appUserId, record =>
    record.proofSentAt || activeProofCode(record, now)
      ? null
      : withNewProofCode(record, generateProofCode(), now)
  );
}

/** False when that code is no longer the one to use. */
export function sendArtistProof(
  appUserId: string,
  input: { readonly code: string; readonly place: ProofPlace },
  now = new Date()
): Promise<boolean> {
  return changeOwnClaim(appUserId, record =>
    withProofSent(record, { ...input, now })
  );
}

/**
 * The reviewer could not tell from this proof. The artist gets a new code and
 * the claim keeps waiting. False when no proof is waiting to be checked.
 */
export async function requestMoreProof(
  profileId: string,
  now = new Date()
): Promise<boolean> {
  const [row] = await db
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  const record = readClaimVerification(row?.settings);
  return record
    ? changeProof({ profileId, record }, current =>
        withMoreProofRequested(current, generateProofCode(), now)
      )
    : false;
}
