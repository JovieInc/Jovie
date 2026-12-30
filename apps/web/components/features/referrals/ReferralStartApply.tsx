'use client';

import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { applyReferralCode } from '@/lib/referrals/apply-referral-code.client';

/**
 * Applies ?ref= from /start to POST /api/referrals/apply once the visitor is
 * signed in. Referral loop UTMs should already be on the URL from shared links.
 */
export function ReferralStartApply({
  isSignedIn,
}: Readonly<{ isSignedIn: boolean }>) {
  const searchParams = useSearchParams();
  const appliedRef = useRef(false);
  const { mutate } = useMutation({
    mutationFn: applyReferralCode,
    onError: () => {
      appliedRef.current = false;
    },
  });

  useEffect(() => {
    if (!isSignedIn || appliedRef.current) return;
    const ref = searchParams.get('ref')?.trim();
    if (!ref) return;
    appliedRef.current = true;
    mutate(ref);
  }, [isSignedIn, mutate, searchParams]);

  return null;
}
