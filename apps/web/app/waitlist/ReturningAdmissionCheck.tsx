'use client';

import { Button } from '@jovie/ui';
import { useEffect, useState } from 'react';
import { useOnboardingClaim } from '@/components/features/onboarding/useOnboardingClaim';

/** The claim endpoint owns eligibility and the checkout handoff. */
export function ReturningAdmissionCheck({
  placesOpenAt,
  checkOnMount = true,
}: {
  readonly checkOnMount?: boolean;
  readonly placesOpenAt?: string | null;
}) {
  const [attempt, setAttempt] = useState(0);
  const status = useOnboardingClaim(attempt, checkOnMount || attempt > 0);
  const busy =
    status === 'pending' ||
    status === 'retry-after-webhook' ||
    status === 'claimed';
  useEffect(() => {
    if (busy || (status === 'idle' && checkOnMount)) return;
    const untilReset = placesOpenAt ? Date.parse(placesOpenAt) - Date.now() : 0;
    const delay = Math.min(60000, 5000 * 2 ** Math.min(attempt, 4));
    const timer = setTimeout(
      () => setAttempt(n => n + 1),
      untilReset > 0 ? Math.min(delay, untilReset) : delay
    );
    return () => clearTimeout(timer);
  }, [attempt, busy, checkOnMount, placesOpenAt, status]);

  return (
    <>
      <Button
        type='button'
        variant='primary'
        size='lg'
        disabled={busy}
        onClick={() => setAttempt(n => n + 1)}
      >
        Check Again
      </Button>
      <span role='status' className='sr-only'>
        {busy
          ? 'Checking access…'
          : status === 'no-op'
            ? 'Sign-up is still paused.'
            : ''}
      </span>
      {status === 'error' ? (
        <p role='alert' className='mt-2 text-sm'>
          We couldn’t check just now. We’ll try again.
        </p>
      ) : null}
    </>
  );
}
