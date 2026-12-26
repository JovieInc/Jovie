'use client';

import { type ReactNode, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { cn } from '@/lib/utils';

export interface UpgradeScreenProps {
  /** The offer or the confirmation: plan, price or title, lines, actions. */
  readonly children: ReactNode;
  /** Top-left way out, such as a Back control. */
  readonly back?: ReactNode;
  /** The artist's own page, drawn below the actions. */
  readonly preview?: ReactNode;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

/**
 * The full-page frame for the upgrade decision and the screen after paying
 * (JOV-17982): no app shell and no boxes. A quiet mark, one centred column
 * that fits a phone above the fold, and the artist's own page below it.
 */
export function UpgradeScreen({
  children,
  back,
  preview,
  className,
  'data-testid': testId,
}: UpgradeScreenProps) {
  return (
    <main
      id='main-content'
      className={cn(
        'flex min-h-svh flex-col items-center overflow-x-clip bg-page px-5 pt-4 text-primary-token sm:px-8 sm:pt-6',
        className
      )}
      data-testid={testId}
    >
      <header className='relative flex h-11 w-full max-w-6xl items-center justify-center'>
        {back ? (
          <div className='absolute inset-y-0 left-0 flex items-center'>
            {back}
          </div>
        ) : null}
        <BrandLogo size='chrome' tone='white' />
      </header>
      <div className='mt-6 flex w-full max-w-sm flex-col items-center text-center sm:mt-10'>
        {children}
      </div>
      {preview ? (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <div className='mt-8 flex w-full max-w-xs flex-1 flex-col sm:mt-10'>
              {preview}
            </div>
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </main>
  );
}
