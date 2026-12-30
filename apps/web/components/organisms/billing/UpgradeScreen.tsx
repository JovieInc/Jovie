'use client';

import { type ReactNode, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Wordmark } from '@/lib/brand/primitives';
import { cn } from '@/lib/utils';

import styles from './UpgradeScreen.module.css';
export interface UpgradeScreenProps {
  /** The offer or the confirmation: plan, price or title, lines, actions. */
  readonly children: ReactNode;
  /** Quiet exit at the top right. */
  readonly back?: ReactNode;
  /** The artist's own page, drawn below the actions. */
  readonly preview?: ReactNode;
  readonly wide?: boolean;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

export function UpgradeHeading({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <h1 className={cn(styles.heading, 'font-display text-balance font-medium')}>
      {children}
    </h1>
  );
}

export function UpgradeScreen({
  children,
  back,
  preview,
  wide,
  className,
  'data-testid': testId,
}: UpgradeScreenProps) {
  return (
    <main
      id='main-content'
      className={cn(
        styles.frame,
        'dark flex min-h-svh flex-col items-center overflow-x-clip bg-page px-4 pb-6 text-primary-token',
        className
      )}
      data-testid={testId}
    >
      <header className='flex h-14 w-full items-center justify-between px-1 text-app text-secondary-token md:px-6'>
        <Wordmark
          height={25}
          title='Jovie'
          color='var(--color-text-primary-token)'
          className='w-auto text-primary-token'
        />
        {back}
      </header>
      <div
        className={cn(
          'mt-1.5 flex w-full flex-col items-center text-center md:mt-8',
          wide ? 'max-w-5xl' : 'max-w-sm'
        )}
      >
        {children}
      </div>
      {preview ? (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <div className='mt-8 flex w-full flex-1 flex-col items-center sm:mt-10'>
              {preview}
            </div>
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </main>
  );
}
