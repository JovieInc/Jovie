'use client';

import { useOnboardingClaim } from '@/components/features/onboarding/useOnboardingClaim';

/**
 * Asks once for a new admission decision when an artist our own checks held
 * opens their receipt again. Renders nothing: an admitted artist moves on to
 * checkout, and everyone else keeps the receipt they already see.
 */
export function ReturningAdmissionCheck() {
  useOnboardingClaim();
  return null;
}
