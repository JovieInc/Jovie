'use server';

import { redirect } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';
import { getOptionalAuth } from '@/lib/auth/cached';
import { isProofPlace } from '@/lib/claim/artist-proof';
import {
  issueArtistProofCode,
  sendArtistProof,
} from '@/lib/claim/artist-proof.server';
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
      route: APP_ROUTES.CLAIM_STATUS,
    });
  }
  redirect(
    error ? `${APP_ROUTES.CLAIM_STATUS}?e=${error}` : APP_ROUTES.CLAIM_STATUS
  );
}

export async function getProofCodeAction() {
  await changeProof(async appUserId => {
    // False means a code already exists; the page shows it.
    await issueArtistProofCode(appUserId);
    return null;
  });
}

export async function sendProofAction(formData: FormData) {
  await changeProof(async appUserId => {
    const place = formData.get('place');
    if (!isProofPlace(place)) return 'no_place';
    const code = String(formData.get('code') ?? '');
    return (await sendArtistProof(appUserId, { code, place }))
      ? null
      : 'old_code';
  });
}
