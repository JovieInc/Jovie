'use client';

import { StaleScriptErrorFallback } from '@/components/providers/StaleScriptErrorFallback';
import type { ErrorProps } from '@/types/common';

export default function RootError({ error, reset }: ErrorProps) {
  return (
    <StaleScriptErrorFallback
      error={error}
      reset={reset}
      description='An unexpected error occurred.'
    />
  );
}
