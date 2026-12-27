'use client';
import { Button } from '@jovie/ui';
import { useState } from 'react';
import { track } from '@/lib/analytics';

function getVerificationButtonLabel(state: string): string {
  if (state === 'success') return 'Verification Requested';
  if (state === 'submitting') return 'Sending Request…';
  return 'Request Badge';
}

export function RequestBadge({
  source = 'claim_status',
}: {
  readonly source?: string;
}) {
  const [requestState, setRequestState] = useState<
    'idle' | 'submitting' | 'success' | 'error'
  >('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const handleRequestVerification = async () => {
    if (requestState === 'submitting') return;

    setRequestState('submitting');
    setFeedback(null);

    try {
      const response = await fetch('/api/verification/request', {
        method: 'POST',
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          body?.error ??
            'We could not send your request. Please try again in a moment.'
        );
      }

      track('verification_request_submitted', {
        source,
      });
      setRequestState('success');
      setFeedback('Request sent. Our team has been notified.');
    } catch (error) {
      setRequestState('error');
      setFeedback(
        error instanceof Error
          ? error.message
          : 'We could not send your request. Please try again in a moment.'
      );
    }
  };

  return (
    <>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        onClick={handleRequestVerification}
        disabled={requestState === 'submitting' || requestState === 'success'}
      >
        {getVerificationButtonLabel(requestState)}
      </Button>
      {feedback && (
        <output className='w-full text-xs text-secondary-token'>
          {feedback}
        </output>
      )}
    </>
  );
}
