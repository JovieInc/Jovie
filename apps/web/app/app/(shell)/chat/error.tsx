'use client';

import { Button } from '@jovie/ui';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect } from 'react';
import { ChatWorkspaceSurface } from '@/components/jovie/ChatWorkspaceSurface';
import { captureErrorInSentry } from '@/lib/errors/capture';
import { isDeploymentSkewError } from '@/lib/errors/deployment-skew';
import type { ErrorProps } from '@/types/common';

export default function ChatError({ error, reset }: ErrorProps) {
  const router = useRouter();
  const isSkewError = isDeploymentSkewError(error);

  useEffect(() => {
    console.error('[ChatError]', error);
    captureErrorInSentry(error, 'chat', {
      digest: error.digest,
      deploymentSkew: isSkewError,
    });
  }, [error, isSkewError]);

  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <ChatWorkspaceSurface>
      <div className='flex h-full items-center justify-center p-6'>
        <div className='flex max-w-sm flex-col items-center gap-3 px-6 py-8 text-center'>
          <AlertCircle className='h-8 w-8 text-tertiary-token' />
          <div className='space-y-1'>
            <p className='text-sm font-medium text-primary-token'>
              {isSkewError ? 'App updated' : "Conversation couldn't load"}
            </p>
            <p className='text-sm text-secondary-token'>
              {isSkewError
                ? 'The app was just updated. Reload to continue.'
                : 'Something went wrong. Please try again.'}
            </p>
          </div>
          <Button
            onClick={isSkewError ? () => globalThis.location.reload() : retry}
            variant='secondary'
            size='sm'
            className='gap-2'
          >
            <RefreshCw className='h-4 w-4' />
            {isSkewError ? 'Reload' : 'Retry'}
          </Button>
        </div>
      </div>
    </ChatWorkspaceSurface>
  );
}
