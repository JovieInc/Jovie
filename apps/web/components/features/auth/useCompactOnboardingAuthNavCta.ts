'use client';

import { useEffect } from 'react';
import { subscribeOnboardingAuthCta } from '@/lib/auth/onboarding-auth-cta-bridge';

function activateAuthCtaLink(selector: string): boolean {
  const el = document.querySelector<HTMLAnchorElement>(selector);
  if (!el) return false;
  const href = el.getAttribute('href');
  if (!href) return false;
  // Prefer the real link activation; jsdom's MouseEvent(view) shim can throw,
  // so fall back to assign (same destination as the visible CTA).
  try {
    el.click();
  } catch {
    window.location.assign(href);
  }
  return true;
}

/**
 * Compact onboarding AuthShell (ONB-76): chat “sign in” / “trouble signing in”
 * free-text activates the same mode-switch / support links as the visible CTAs.
 */
export function useCompactOnboardingAuthNavCta(compact: boolean): void {
  useEffect(() => {
    if (!compact) return;
    return subscribeOnboardingAuthCta(intent => {
      if (intent.kind === 'sign-in') {
        return activateAuthCtaLink('[data-auth-cta="sign-in"]');
      }
      if (intent.kind === 'trouble') {
        return activateAuthCtaLink('[data-auth-cta="trouble"]');
      }
      return false;
    });
  }, [compact]);
}
