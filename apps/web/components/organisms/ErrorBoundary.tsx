'use client';

import { Button } from '@jovie/ui';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect, useState } from 'react';
import {
  ErrorDetails,
  generateErrorRef,
} from '@/features/feedback/ErrorDetails';
import { RECOVERY_COPY } from '@/features/feedback/recovery-contract';
import { captureErrorInSentry } from '@/lib/errors/capture';
import { isDeploymentSkewError } from '@/lib/errors/deployment-skew';

interface ErrorBoundaryProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
  readonly context: string;
  readonly message?: string;
}

export default function ErrorBoundary({
  error,
  reset,
  context,
  message = "We couldn't load this page. Give it another try.",
}: ErrorBoundaryProps) {
  const router = useRouter();
  const isSkewError = isDeploymentSkewError(error);
  const [errorRef] = useState(() =>
    isSkewError || error.digest ? undefined : generateErrorRef()
  );

  useEffect(() => {
    console.error(`[${context} Error]`, error);
    captureErrorInSentry(error, context.toLowerCase(), {
      digest: error.digest,
      errorRef,
      deploymentSkew: isSkewError,
    });
  }, [error, context, isSkewError, errorRef]);

  const displayMessage = isSkewError
    ? 'The app was just updated. Reload to continue.'
    : message;

  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  const primaryAction = isSkewError
    ? { label: 'Reload', onClick: () => globalThis.location.reload() }
    : { label: RECOVERY_COPY.retryLabel, onClick: retry };

  return (
    <div
      className='flex flex-1 flex-col items-center justify-center px-4 py-12 text-center'
      role='alert'
      aria-live='polite'
    >
      <div className='w-full max-w-sm space-y-4'>
        <div className='flex justify-center'>
          <div className='flex h-10 w-10 items-center justify-center text-destructive'>
            <AlertTriangle className='h-6 w-6' aria-hidden='true' />
          </div>
        </div>

        <div className='space-y-1.5'>
          <h3 className='text-sm font-medium text-secondary-token'>
            {isSkewError ? 'App updated' : 'Something went wrong'}
          </h3>
          <p className='text-app text-tertiary-token'>{displayMessage}</p>
        </div>

        <div className='flex justify-center' data-recovery-actions=''>
          <Button variant='primary' size='sm' onClick={primaryAction.onClick}>
            {primaryAction.label}
          </Button>
        </div>

        {!isSkewError && (
          <ErrorDetails
            error={error}
            errorRef={errorRef}
            extraContext={{ Context: context }}
          />
        )}
      </div>
    </div>
  );
}
