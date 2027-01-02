'use client';

import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAuthSafe } from '@/hooks/useJovieAuth';
import {
  applyReferralCode,
  ReferralApplyError,
} from '@/lib/referrals/apply-referral-code.client';
import {
  clearPendingReferralCode,
  readPendingReferralCode,
  writePendingReferralCode,
} from '@/lib/referrals/pending-referral-code.client';

/**
 * Applies ?ref= from /start to POST /api/referrals/apply once the visitor is
 * signed in. Referral loop UTMs should already be on the URL from shared links.
 */
export function ReferralStartApply({
  isSignedIn: ssrSignedIn,
}: Readonly<{ isSignedIn: boolean }>) {
  const auth = useAuthSafe();
  const searchParams = useSearchParams();
  const appliedRef = useRef(false);
  const signedIn = ssrSignedIn || (auth.isLoaded && auth.isSignedIn === true);

  const { mutate } = useMutation({
    mutationFn: applyReferralCode,
    onSuccess: () => {
      clearPendingReferralCode();
    },
    onError: (error: unknown) => {
      appliedRef.current = false;
      if (error instanceof ReferralApplyError && error.status === 400) {
        clearPendingReferralCode();
      }
    },
  });

  useEffect(() => {
    const urlRef = searchParams.get('ref')?.trim();
    if (urlRef && !signedIn) {
      writePendingReferralCode(urlRef);
    }
  }, [searchParams, signedIn]);

  useEffect(() => {
    if (!signedIn || appliedRef.current) return;
    const urlRef = searchParams.get('ref')?.trim();
    const code = urlRef || readPendingReferralCode();
    if (!code) return;
    appliedRef.current = true;
    mutate(code);
  }, [signedIn, mutate, searchParams]);

  return null;
}
