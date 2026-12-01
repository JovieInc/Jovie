/**
 * Client bridge: onboarding chat free-text → optional post-Keep Instagram /
 * TikTok enrichment chips (ONB-78 / JOV-16328).
 *
 * PostKeepEnrichmentChips registers while mounted; OnboardingChat dispatches
 * when the auth anchor is visible and the message mirrors expand / platform /
 * URL free-text. Reversible: remove subscribers + intercept and behavior falls
 * back to chat (including the dishonest Attach Account invent path).
 */

import type { EnrichmentStepCtaIntent } from '@/lib/chat/onboarding-script/enrichment-cta-intent';

export type OnboardingEnrichmentCtaListener = (
  intent: EnrichmentStepCtaIntent
) => boolean;

const listeners = new Set<OnboardingEnrichmentCtaListener>();

export function subscribeOnboardingEnrichmentCta(
  listener: OnboardingEnrichmentCtaListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Returns true when at least one subscriber handled the intent. */
export function dispatchOnboardingEnrichmentCta(
  intent: EnrichmentStepCtaIntent
): boolean {
  let handled = false;
  for (const listener of listeners) {
    if (listener(intent)) handled = true;
  }
  return handled;
}

/** Test helper — clears subscribers between unit cases. */
export function resetOnboardingEnrichmentCtaListenersForTests(): void {
  listeners.clear();
}
