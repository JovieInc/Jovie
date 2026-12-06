/**
 * Claims fail closed while Spotify cannot confirm reach (JOV-16140,
 * 2026-11-29: Spotify answered 403 to every call for hours).
 *
 * A self-serve claim is only allowed below the reach threshold
 * (`claim-verification.ts`). When no follower count is stored and Spotify
 * cannot be asked, that check has no answer, and an answer of "unknown" must
 * not let a large artist through. So the identity is held instead: a
 * `pending_verification` request flagged `reachUnknown`, which keeps the
 * Spotify identity off the profile like any open request. No operator card is
 * filed for it. The `claim_reach_recheck` ingestion job asks Spotify again
 * with backoff and, once it answers, finishes the claim the way it would have
 * gone: verification for a large artist, the self-serve link for anyone else.
 *
 * Pure module: no I/O.
 */

import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
  claimVerificationPendingMessage,
} from './claim-verification';

/** Reach value meaning "Spotify could not confirm it"; never a real count. */
export const UNKNOWN_CLAIM_REACH = -1;

export const CLAIM_REACH_RECHECK_JOB_TYPE = 'claim_reach_recheck';

export function isUnknownClaimReach(reach: number | null | undefined) {
  return reach === UNKNOWN_CLAIM_REACH;
}

/** True for a claim held only because Spotify could not confirm its reach. */
export function isReachHold(record: ClaimVerificationRecord | null): boolean {
  return (
    record?.status === 'pending_verification' &&
    (record as { readonly reachUnknown?: unknown }).reachUnknown === true
  );
}

/** The held request stored on the requester's own profile. */
export function buildReachHold(input: {
  readonly spotifyArtistId: string;
  readonly artistName: string | null;
  readonly paid: boolean;
  readonly proofOnly?: boolean;
  readonly proofCode?: string;
  readonly acquisitionId?: string | null;
  readonly now: Date;
}): ClaimVerificationRecord {
  const hold: ClaimVerificationRecord & { readonly reachUnknown: true } = {
    ...buildClaimVerificationRequest({ ...input, reach: 0 }),
    status: 'pending_verification',
    acquisitionId: input.acquisitionId ?? null,
    reachUnknown: true,
  };
  return hold;
}

/** The record without the hold flag, once reach is known. */
export function withoutReachHold(
  record: ClaimVerificationRecord
): ClaimVerificationRecord {
  const { reachUnknown: _held, ...rest } = record as ClaimVerificationRecord & {
    readonly reachUnknown?: unknown;
  };
  return rest;
}

/** What the requester sees while the claim waits on verification or reach. */
export function claimPendingMessage(
  artistName: string | null | undefined,
  reach: number
): string {
  if (!isUnknownClaimReach(reach)) {
    return claimVerificationPendingMessage(artistName);
  }
  const who = artistName?.trim() || 'this artist';
  return `Spotify isn't answering right now, so we can't confirm ${who} yet. Your profile works in the meantime, and we'll finish linking the artist automatically once Spotify is back.`;
}
