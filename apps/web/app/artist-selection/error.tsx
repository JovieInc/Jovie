'use client';

import ErrorBoundary from '@/components/organisms/ErrorBoundary';
import type { ErrorProps } from '@/types/common';

export default function ArtistSelectionError({
  error,
  reset,
  retry,
}: ErrorProps) {
  return (
    <ErrorBoundary
      error={error}
      reset={reset}
      retry={retry}
      context='ArtistSelection'
    />
  );
}
