import { APP_ROUTES } from '@/constants/routes';
import { activeProofCode } from '@/lib/claim/artist-proof';
import type { ArtistProof } from '@/lib/claim/artist-proof.server';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';

export const CLAIM_STATUS_ERRORS = {
  no_place: 'Choose where you put the code, then send it again.',
  old_code: 'That code no longer works. Use the one on this page.',
  not_saved: 'We couldn’t save that. Try again in a minute.',
} as const;

export type ClaimStatusError = keyof typeof CLAIM_STATUS_ERRORS;

export function parseClaimStatusError(value: unknown): ClaimStatusError | null {
  return typeof value === 'string' && Object.hasOwn(CLAIM_STATUS_ERRORS, value)
    ? (value as ClaimStatusError)
    : null;
}

export function claimStatusSignInHref(): string {
  return `${APP_ROUTES.SIGNIN}?${new URLSearchParams({ redirect_url: CLAIM_STATUS_HREF })}`;
}

/** Keep the full claim, reviewer identity and payment identifiers on the server. */
export function claimView(
  { handle, stage, record, refundStatus }: ArtistProof,
  now: Date
) {
  return {
    handle,
    stage,
    refundStatus,
    paid: Boolean(record.paidAt),
    active:
      stage === 'proof_needed' || stage === 'more_proof_needed'
        ? activeProofCode(record, now)
        : null,
    // Telling us never takes the code away: the line stays copyable while we
    // check, and the artist can go back while the code still works.
    sentCode: stage === 'being_checked' ? record.proofCode : undefined,
    reopen: stage === 'being_checked' ? activeProofCode(record, now) : null,
    reason:
      stage === 'more_proof_needed' ? record.decisionReason?.trim() : undefined,
    proofPlace: record.proofPlace,
    proofSentAt: record.proofSentAt,
  };
}
