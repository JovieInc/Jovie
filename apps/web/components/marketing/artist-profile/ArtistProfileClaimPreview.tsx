'use client';

import { useRef } from 'react';
import { MobileWebScreen } from '@/components/marketing/device/DeviceScreen';
import { OnboardingHandleStep } from '@/features/dashboard/organisms/onboarding/OnboardingHandleStep';
import { ONBOARDING_STEPS } from '@/features/dashboard/organisms/onboarding-v2/shared/types';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

const handleValidation = {
  available: true,
  checking: false,
  error: null,
  clientValid: true,
  suggestions: [],
};

function noop() {}

export function ArtistProfileClaimPreview() {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      role='img'
      aria-label={`Jovie onboarding with ${TIM_WHITE_PROFILE.publicProfileDisplay} ready to claim.`}
    >
      <MobileWebScreen className='aspect-auto rounded-none border-0 border-t bg-surface-0 px-4 pt-5'>
        <div inert>
          <OnboardingHandleStep
            title={ONBOARDING_STEPS[0].title}
            handleInput={TIM_WHITE_PROFILE.publicProfileHandle}
            handleValidation={handleValidation}
            isHydrated
            stateError={null}
            isSubmitting={false}
            isTransitioning={false}
            ctaDisabledReason={null}
            inputRef={inputRef}
            onHandleChange={noop}
            onSubmit={event => event?.preventDefault()}
          />
        </div>
      </MobileWebScreen>
    </div>
  );
}
