import type { ComponentProps } from 'react';
import { OnboardingChat } from '@/components/features/onboarding/OnboardingChat';

const COMPOSER_ENTRY = { status: 'available', handle: 'test-handle' } as const;

/**
 * A blank /start opens the "Who are you?" step (JOV-17962). Composer mechanics
 * are exercised on the handle entry, which keeps the composer.
 */
export function ComposerEntryChat(
  props: Readonly<ComponentProps<typeof OnboardingChat>>
) {
  return (
    <OnboardingChat
      entryProfile={props.starterHandoff ? null : COMPOSER_ENTRY}
      {...props}
    />
  );
}
