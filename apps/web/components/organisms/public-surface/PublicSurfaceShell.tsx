'use client';

import Image from 'next/image';
import { BackgroundPattern } from '@/components/atoms/BackgroundPattern';
import { cn } from '@/lib/utils';

export interface PublicSurfaceShellProps {
  readonly ambientMediaUrl?: string | null;
  readonly backgroundPattern?: 'grid' | 'dots' | 'gradient' | 'none';
  readonly showGradientBlurs?: boolean;
  readonly children: React.ReactNode;
  readonly className?: string;
  /**
   * Renders inside a host frame (a marketing device) instead of owning the
   * viewport: fills its parent, no viewport units or desktop card framing.
   */
  readonly embedded?: boolean;
}

export function PublicSurfaceShell({
  ambientMediaUrl,
  backgroundPattern = 'none',
  showGradientBlurs = false,
  children,
  className,
  embedded = false,
}: Readonly<PublicSurfaceShellProps>) {
  return (
    <div
      className={cn(
        embedded
          ? 'profile-viewport profile-viewport--embedded relative h-full overflow-clip bg-base text-primary-token'
          : 'profile-viewport relative h-dvh overflow-clip bg-base text-primary-token md:h-auto md:min-h-dvh md:overflow-x-hidden',
        className
      )}
    >
      {ambientMediaUrl ? (
        <div className='absolute inset-0' aria-hidden='true'>
          <div className='absolute inset-0 sm:inset-[-10%]'>
            <Image
              src={ambientMediaUrl}
              alt=''
              fill
              sizes='(max-width: 767px) 100vw, 680px'
              className='object-cover opacity-28 blur-[84px] saturate-[0.88] sm:scale-[1.05]'
            />
          </div>
          <div className='absolute inset-0 bg-(image:--public-surface-ambient-scrim)' />
        </div>
      ) : null}

      {!ambientMediaUrl && backgroundPattern !== 'none' ? (
        <BackgroundPattern variant={backgroundPattern} />
      ) : null}

      {!ambientMediaUrl && showGradientBlurs ? (
        <>
          <div className='pointer-events-none absolute left-[12%] top-[14%] h-56 w-56 rounded-full bg-(--profile-stage-glow-a) blur-3xl sm:h-72 sm:w-72 md:h-[26rem] md:w-[26rem]' />
          <div className='pointer-events-none absolute bottom-[10%] right-[10%] h-56 w-56 rounded-full bg-(--profile-stage-glow-b) blur-3xl sm:h-72 sm:w-72 md:h-[24rem] md:w-[24rem]' />
        </>
      ) : null}

      {children}
    </div>
  );
}
