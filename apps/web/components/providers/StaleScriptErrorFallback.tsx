'use client';

import { useEffect } from 'react';
import { SystemBErrorFallback } from '@/components/providers/SystemBErrorFallback';
import { RECOVERY_COPY } from '@/features/feedback/recovery-contract';
import {
  isStaleScriptError,
  reloadOnceForStaleScript,
} from '@/lib/errors/stale-script-recovery';
import type { ErrorProps } from '@/types/common';

export function StaleScriptErrorFallback({
  error,
  reset,
  description,
}: ErrorProps & { readonly description: string }) {
  const stale = isStaleScriptError(error);

  useEffect(() => {
    if (!stale) return;
    void reloadOnceForStaleScript(error);
  }, [error, stale]);

  return (
    <SystemBErrorFallback
      description={
        stale ? 'The app was updated. Reload to continue.' : description
      }
      digest={error.digest}
      action={
        stale
          ? {
              type: 'button',
              label: 'Reload',
              onClick: () => globalThis.location.reload(),
            }
          : {
              type: 'button',
              label: RECOVERY_COPY.retryLabel,
              onClick: reset,
            }
      }
    />
  );
}
