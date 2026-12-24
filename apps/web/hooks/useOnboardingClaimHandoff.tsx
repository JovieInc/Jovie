'use client';

import { createContext, use } from 'react';
import type { ClaimStatus } from '@/components/features/onboarding/useOnboardingClaim';

/**
 * Claim handoff status for the signed-in Keep card (ONB-36).
 * Shell owns `useOnboardingClaim`; the propose-next-step card reads this so
 * in-chat copy cannot promise a receipt after claim already failed.
 *
 * Lives under hooks/ (not components/) so story/cert gates do not treat it
 * as a new UI surface — it only publishes a status string.
 */
export type ClaimHandoffStatus = ClaimStatus | 'waitlist-saved';

const OnboardingClaimHandoffContext = createContext<ClaimHandoffStatus>('idle');
const noRetry = () => {};
const OnboardingClaimRetryContext = createContext<() => void>(noRetry);

export function OnboardingClaimHandoffProvider({
  status,
  onRetryClaim = noRetry,
  children,
}: {
  readonly status: ClaimHandoffStatus;
  /** Re-run the claim, e.g. after the signed-in card collects a missing link. */
  readonly onRetryClaim?: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <OnboardingClaimRetryContext.Provider value={onRetryClaim}>
      <OnboardingClaimHandoffContext.Provider value={status}>
        {children}
      </OnboardingClaimHandoffContext.Provider>
    </OnboardingClaimRetryContext.Provider>
  );
}

export function useOnboardingClaimRetry(): () => void {
  return use(OnboardingClaimRetryContext);
}

export function useOnboardingClaimHandoffStatus(): ClaimHandoffStatus {
  return use(OnboardingClaimHandoffContext);
}
