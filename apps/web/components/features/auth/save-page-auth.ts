'use client';

import { useEffect, useState } from 'react';
import { authClient } from '@/lib/auth/client';
import { detectInAppBrowser } from '@/lib/profile/one-right-thing/visitor-signals';

export interface SavePageAuth {
  readonly page:
    | { step: 'save' | 'email' }
    | { step: 'session'; sent: number }
    | {
        step: 'code';
        email: string;
        sent: number;
        /** The email may not have gone out: say so, and start no resend wait. */
        unconfirmed?: boolean;
      };
  readonly openEmail: () => void;
  readonly sent: (email: string, unconfirmed?: boolean) => void;
  readonly providerFailed: (failed: boolean) => void;
  readonly wrong: (wrong: boolean) => void;
  readonly start: () => boolean;
  readonly complete: () => void;
}

// Better Auth starts its session read when it accepts the OTP. A slow or
// missing session is recoverable without spending another one-time code.
// Only the existing session provider can advance setup to the claim.
export function useSessionRetry(waiting: boolean) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!waiting || expired) return;
    const timer = setTimeout(() => setExpired(true), 10000);
    return () => clearTimeout(timer);
  }, [waiting, expired]);
  function retry() {
    setExpired(false);
    authClient.$store.notify('$sessionSignal');
  }
  return { expired, retry };
}

/**
 * Google refuses sign-in inside an app's own browser, so a visitor who opened
 * our link in Instagram, TikTok or Facebook would reach an error page.
 */
export function googleRefusesBrowser(userAgent: string) {
  return detectInAppBrowser(userAgent) !== null;
}
