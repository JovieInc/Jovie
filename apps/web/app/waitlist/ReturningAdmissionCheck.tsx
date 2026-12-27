'use client';

import { Button } from '@jovie/ui';
import { useEffect, useState } from 'react';
import {
  type ClaimStatus,
  useOnboardingClaim,
} from '@/components/features/onboarding/useOnboardingClaim';

function isBusy(status: ClaimStatus) {
  return (
    status === 'pending' ||
    status === 'retry-after-webhook' ||
    status === 'claimed'
  );
}

/** The claim endpoint owns eligibility and the checkout handoff. */
export function ReturningAdmissionCheck({
  placesOpenAt,
  checkOnMount = true,
  onSupport,
}: {
  readonly onSupport: () => void;
  readonly checkOnMount?: boolean;
  readonly placesOpenAt?: string | null;
}) {
  const [attempt, setAttempt] = useState(0);
  const status = useOnboardingClaim(
    attempt,
    checkOnMount || attempt > 0,
    onSupport
  );
  const busy = isBusy(status);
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
    <AdmissionControl status={status} onCheck={() => setAttempt(n => n + 1)} />
  );
}

export function AdmissionControl({
  status,
  onCheck,
}: {
  readonly status: ClaimStatus;
  readonly onCheck: () => void;
}) {
  return (
    <>
      <Button
        type='button'
        variant='primary'
        size='lg'
        disabled={isBusy(status)}
        onClick={onCheck}
      >
        Check Again
      </Button>
      <span role='status' className='sr-only'>
        {isBusy(status)
          ? 'Checking access…'
          : status === 'no-op'
            ? 'Your request is still pending.'
            : ''}
      </span>
      {status === 'error' ? (
        <p role='alert' className='mt-2 text-pretty text-sm'>
          We couldn’t check just now. We’ll try again.
        </p>
      ) : null}
    </>
  );
}
