/**
 * Client bridge: onboarding chat free-text → compact AuthShell CTAs (ONB-74).
 *
 * Compact AuthShell / EmailCodeAuthForm register while mounted; OnboardingChat
 * dispatches when the auth anchor is visible and the message mirrors a CTA.
 * Reversible: remove subscribers + intercept and behavior falls back to chat.
 */

import type { AuthStepCtaIntent } from '@/lib/chat/onboarding-script/auth-cta-intent';

export type OnboardingAuthCtaListener = (intent: AuthStepCtaIntent) => boolean;

const listeners = new Set<OnboardingAuthCtaListener>();

export function subscribeOnboardingAuthCta(
  listener: OnboardingAuthCtaListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Returns true when at least one subscriber handled the intent. */
export function dispatchOnboardingAuthCta(intent: AuthStepCtaIntent): boolean {
  let handled = false;
  for (const listener of listeners) {
    if (listener(intent)) handled = true;
  }
  return handled;
}

/** Test helper — clears subscribers between unit cases. */
export function resetOnboardingAuthCtaListenersForTests(): void {
  listeners.clear();
}
