'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';

const OnboardingInterviewModal = dynamic(
  () =>
    import('@/components/onboarding/OnboardingInterviewModal').then(
      module => module.OnboardingInterviewModal
    ),
  { ssr: false }
);

/**
 * The interview opens from one link after setup, so Home only downloads it
 * then. The dialog strips the param from the address once it opens; it stays
 * mounted here so that never closes it.
 */
export function OnboardingInterviewModalLazy({
  initialRequested,
}: {
  readonly initialRequested: boolean;
}) {
  const [requested, setRequested] = useState(initialRequested);
  if (initialRequested && !requested) setRequested(true);
  return requested ? (
    <OnboardingInterviewModal initialRequested={initialRequested} />
  ) : null;
}
