'use client';

import '../../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import { useEffect } from 'react';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from '@/components/features/onboarding/OnboardingStepFrame';
import { APP_ROUTES } from '@/constants/routes';
import { captureErrorInSentry } from '@/lib/errors/capture';
import type { ErrorProps } from '@/types/common';

const screens = {
  '(dynamic)/start': {
    title: 'Setup couldn’t load',
    detail: 'Try again or contact us for help with your page.',
    support: true,
  },
  claim: {
    title: 'Your claim couldn’t load',
    detail: 'Try again or contact us for help with your claim.',
    support: true,
  },
  'billing/success': {
    title: "We couldn't check your payment yet",
    detail: 'Check again before you pay a second time',
    support: false,
  },
  'onboarding/checkout': {
    title: 'Checkout couldn’t load',
    detail: 'Try again or open Jovie to continue.',
    support: false,
  },
} as const;

export function SignupRecovery({
  error,
  context,
}: {
  readonly error?: ErrorProps['error'];
  readonly context: keyof typeof screens;
}) {
  useEffect(() => {
    if (error) captureErrorInSentry(error, context, { digest: error.digest });
  }, [error, context]);
  const { title, detail, support } = screens[context];
  return (
    <OnboardingStepFrame>
      <div className='flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4'>
        <OnboardingStepHeading title={title} detail={detail} />
        <div className='system-b-onboarding-live-actions'>
          <Button type='button' onClick={() => globalThis.location.reload()}>
            {context === 'billing/success' ? 'Check Again' : 'Try Again'}
          </Button>
          <Button asChild variant='ghost'>
            <a href={support ? APP_ROUTES.SUPPORT : APP_ROUTES.DASHBOARD}>
              {support ? 'Contact Support' : 'Open Jovie'}
            </a>
          </Button>
        </div>
      </div>
    </OnboardingStepFrame>
  );
}
