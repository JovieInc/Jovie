// @coverage-via apps/web/tests/unit/app/start-page.test.tsx
'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * Applies ?ref= from /start to POST /api/referrals/apply once the visitor is
 * signed in. Referral loop UTMs should already be on the URL from shared links.
 */
export function ReferralStartApply({
  isSignedIn,
}: Readonly<{ isSignedIn: boolean }>) {
  const searchParams = useSearchParams();
  const appliedRef = useRef(false);

  useEffect(() => {
    if (!isSignedIn || appliedRef.current) return;
    const ref = searchParams.get('ref')?.trim();
    if (!ref) return;
    appliedRef.current = true;
    void fetch('/api/referrals/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: ref }),
    }).catch(() => {
      appliedRef.current = false;
    });
  }, [isSignedIn, searchParams]);

  return null;
}
