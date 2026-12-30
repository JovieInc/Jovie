'use server';

import { redirect } from 'next/navigation';
import { getOptionalAuth } from '@/lib/auth/cached';
import { isProofPlace } from '@/lib/claim/artist-proof';
import {
  issueArtistProofCode,
  readArtistProof,
  sendArtistProof,
} from '@/lib/claim/artist-proof.server';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { captureError } from '@/lib/error-tracking';
import { claimTokenAccessLimiter } from '@/lib/rate-limit';
import { type ClaimStatusError, claimStatusSignInHref } from './claim-status';

async function changeProof(
  change: (appUserId: string) => Promise<ClaimStatusError | null>
): Promise<never> {
  const { userId } = await getOptionalAuth();
  if (!userId) redirect(claimStatusSignInHref());
  let error: ClaimStatusError | null = 'not_saved';
  try {
    const limit = await claimTokenAccessLimiter.limit(`claim-proof:${userId}`);
    if (limit.success) error = await change(userId);
  } catch (cause) {
    await captureError('Artist proof change failed', cause, {
      route: CLAIM_STATUS_HREF,
    });
  }
  redirect(error ? `${CLAIM_STATUS_HREF}&e=${error}` : CLAIM_STATUS_HREF);
}

export async function getProofCodeAction() {
  await changeProof(async appUserId => {
    // False means a code already exists; the page shows it.
    await issueArtistProofCode(appUserId);
    return null;
  });
}

export async function sendProofAction(code: string, formData: FormData) {
  await changeProof(async appUserId => {
    const place = formData.get('place');
    if (!isProofPlace(place)) return 'no_place';
    return (await sendArtistProof(appUserId, { code: String(code), place }))
      ? null
      : 'old_code';
  });
}

export async function readOwnRefundAction(profileId: string) {
  const { userId } = await getOptionalAuth();
  if (
    !userId ||
    !(await claimTokenAccessLimiter.limit('claim-status:' + userId)).success
  )
    return;
  const proof = await readArtistProof(userId);
  if (
    proof?.profileId === profileId &&
    proof.stage === 'not_confirmed' &&
    proof.record.paidAt
  )
    return proof.refundStatus;
}
