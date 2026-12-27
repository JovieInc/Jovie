import { onNotice } from '@/lib/email/notice-events';
import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import type { ClaimRefundStatus } from '@/lib/stripe/claim-rejection-refund';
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
  readonly refundStatus?: ClaimRefundStatus | undefined;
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
    const refundStatus = await readClaimRefundStatus(refundId);
    const record =
      refundStatus === 'succeeded'
        ? claim.record
        : { ...claim.record, refundId: null };
    return { ...claim, record, refundStatus };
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
  const { moreProofRequestedAt, proofCode } = saved.record;
  if (
    expectedUserId &&
    proofCode &&
    moreProofRequestedAt &&
    moreProofRequestedAt !== proof.record.moreProofRequestedAt
  ) {
    const at = new Date(moreProofRequestedAt);
    await onNotice('more', at, mail =>
      mail.claimPageNotice(proof.profileId, expectedUserId, at, {
        purpose: 'more',
        code: proofCode,
      })
    );
  }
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
    .select({
      settings: creatorProfiles.settings,
      userId: creatorProfiles.userId,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  const record = readClaimVerification(row?.settings);
  return record
    ? changeProof(
        { profileId, record },
        current => withMoreProofRequested(current, generateProofCode(), now),
        row.userId ?? undefined
      )
    : false;
}
