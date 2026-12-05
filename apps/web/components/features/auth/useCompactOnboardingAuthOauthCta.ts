'use client';

import { useEffect } from 'react';
import type { AuthShellMode } from '@/lib/auth/auth-shell-intent';
import type { PrimaryAuthOAuthProvider } from '@/lib/auth/oauth-providers';
import { subscribeOnboardingAuthCta } from '@/lib/auth/onboarding-auth-cta-bridge';

export function getAuthStartErrorMessage(mode: AuthShellMode): string {
  return mode === 'sign-up'
    ? 'Could not start sign-up. Please try again.'
    : 'Could not start sign-in. Please try again.';
}

/**
 * Compact onboarding AuthShell (ONB-74): chat “continue with google|apple”
 * free-text uses the same provider-start path as the visible buttons.
 */
export function useCompactOnboardingAuthOauthCta(
  compact: boolean,
  handleProviderSelect: (provider: PrimaryAuthOAuthProvider) => void
): void {
  useEffect(() => {
    if (!compact) return;
    return subscribeOnboardingAuthCta(intent => {
      if (intent.kind !== 'oauth') return false;
      void handleProviderSelect(intent.provider);
      return true;
    });
  }, [compact, handleProviderSelect]);
}
