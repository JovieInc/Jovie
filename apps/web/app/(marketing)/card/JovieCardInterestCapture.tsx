'use client';

import { ChangelogEmailSignup } from '@/app/(marketing)/changelog/ChangelogEmailSignup';
import type { ChangelogEmailSignupCopy } from '@/app/(marketing)/changelog/changelog-signup-defaults';
import { JOVIE_CARD_INTEREST_SOURCE } from '@/data/jovieCardCopy';
import { PRODUCT_UPDATES_STATUS_COPY } from '@/data/marketing/productUpdatesCopy';
import { JovieAuthValuesProvider, useUserSafe } from '@/hooks/useJovieAuth';

const CARD_SIGNUP_COPY: ChangelogEmailSignupCopy = {
  idleHeading: 'Jovie Card access',
  buttonLabel: 'Join the list',
  consent: 'Includes Jovie Card access updates. Unsubscribe anytime.',
  successHeading: 'Check your email',
  successDescription:
    'Confirm your email to receive Jovie Card access updates.',
  subscribedHeading: 'You’re on the list',
  subscribedDescription: PRODUCT_UPDATES_STATUS_COPY.alreadySubscribed,
};

export function JovieCardInterestCapture() {
  const { user } = useUserSafe();

  return (
    <ChangelogEmailSignup
      source={JOVIE_CARD_INTEREST_SOURCE}
      initialEmail={user?.primaryEmailAddress?.emailAddress ?? ''}
      copy={CARD_SIGNUP_COPY}
      deferSecurityCheck
    />
  );
}

export function JovieCardInterestCaptureWithAuth() {
  return (
    <JovieAuthValuesProvider>
      <JovieCardInterestCapture />
    </JovieAuthValuesProvider>
  );
}
