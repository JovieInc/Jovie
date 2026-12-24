import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { cn } from '@/lib/utils';
import { ONBOARDING_FRAME_CLASS } from './onboarding-shell-frame';

/** The faded 20px mark in the top right corner of every setup step. */
export function OnboardingStepMark() {
  return (
    <BrandLogo
      size={20}
      aria-hidden
      className='system-b-onboarding-step-mark'
    />
  );
}

/**
 * The one headline and one gray line every setup step opens with. Its height
 * on the page is fixed in CSS so nothing jumps between steps (JOV-17962).
 */
export function OnboardingStepHeading({
  id,
  detailId,
  title,
  detail,
}: Readonly<{
  id?: string;
  detailId?: string;
  title: string;
  detail: ReactNode;
}>) {
  return (
    <div className='system-b-onboarding-step-heading'>
      <h1
        id={id}
        className='text-balance'
        data-testid='onboarding-step-headline'
      >
        {title}
      </h1>
      <p id={detailId}>{detail}</p>
    </div>
  );
}

/**
 * The quiet /start canvas (JOV-17962): black page, one light from above, and
 * the mark in the top right. It replaces the app shell and the step rail.
 * `trailing` replaces the bare mark when the mark opens the account menu.
 */
export function OnboardingStepFrame({
  leading,
  trailing,
  children,
  className,
}: Readonly<{
  leading?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
  className?: string;
}>) {
  return (
    <div
      className={cn(
        ONBOARDING_FRAME_CLASS,
        'system-b-onboarding-step-frame relative isolate flex h-dvh min-h-0 w-full flex-col overflow-clip bg-base text-primary-token',
        className
      )}
      data-testid='onboarding-step-frame'
    >
      <div
        aria-hidden='true'
        className='system-b-onboarding-step-light pointer-events-none absolute inset-0 -z-10'
      />
      <header className='relative flex min-h-14 shrink-0 items-start justify-between px-5 py-1.5 sm:min-h-16 sm:px-8 sm:py-2.5'>
        {leading ? (
          <div className='flex min-h-11 min-w-0 items-center'>{leading}</div>
        ) : null}
        <div className='flex min-h-11 min-w-0 flex-1 items-center justify-end gap-2'>
          {trailing ?? <OnboardingStepMark />}
        </div>
      </header>
      <main className='relative flex min-h-0 flex-1 flex-col'>{children}</main>
    </div>
  );
}
