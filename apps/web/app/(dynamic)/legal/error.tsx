'use client';

import ErrorBoundary from '@/components/organisms/ErrorBoundary';
import type { ErrorProps } from '@/types/common';

export default function LegalError({ error, reset, retry }: ErrorProps) {
  return (
    <ErrorBoundary
      error={error}
      reset={reset}
      retry={retry}
      context='Legal'
      message='If this persists, contact support@jov.ie.'
    />
  );
}
