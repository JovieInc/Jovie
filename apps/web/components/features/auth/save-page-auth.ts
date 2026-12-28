'use client';

import { useEffect, useState } from 'react';
import { authClient } from '@/lib/auth/client';
import { detectInAppBrowser } from '@/lib/profile/one-right-thing/visitor-signals';

export interface SavePageAuth {
  readonly page:
    | { step: 'save' }
    | { step: 'email'; email?: string }
    | { step: 'session'; sent: number }
    | { step: 'code'; email: string; sent: number };
  readonly openEmail: () => void;
  readonly sent: (email: string) => void;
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

export function prefersEmailInSetup(userAgent: string) {
  const browser = detectInAppBrowser(userAgent);
  return browser === 'instagram' || browser === 'tiktok';
}
