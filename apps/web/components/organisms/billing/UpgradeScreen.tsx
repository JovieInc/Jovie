'use client';

import { type ReactNode, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import '../../../styles/system-b-app.css';
import { OnboardingStepFrame } from '@/components/features/onboarding/OnboardingStepFrame';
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
    <OnboardingStepFrame
      mainId='main-content'
      leading={back}
      className='min-h-svh'
    >
      <section
        data-onboarding-step='live'
        data-testid={testId}
        className={cn(
          'flex min-h-0 flex-1 flex-col items-center overflow-x-clip overflow-y-auto text-center',
          className
        )}
      >
        <div className='flex w-full max-w-lg shrink-0 flex-col items-center px-5 pb-3'>
          {children}
        </div>
        {preview ? (
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>{preview}</Suspense>
          </ErrorBoundary>
        ) : null}
      </section>
    </OnboardingStepFrame>
  );
}
