'use client';

import { Button } from '@jovie/ui';
import Image from 'next/image';
import { useContext } from 'react';
import { cn } from '@/lib/utils';
import { OnboardingProfilePreviewContext } from './onboarding-profile-preview';
import {
  type OnboardingProfileBuilderState,
  resolvePreviewArtist,
} from './onboardingProfileRailState';

export interface OnboardingProfilePeekStripProps {
  readonly state: OnboardingProfileBuilderState;
  readonly className?: string;
}

/**
 * Compact identity above the composer, with a direct action for the full
 * profile. The shell owns the disclosure so chat input stays mounted.
 */
export function OnboardingProfilePeekStrip({
  state,
  className,
}: OnboardingProfilePeekStripProps) {
  const preview = useContext(OnboardingProfilePreviewContext);
  const artist = resolvePreviewArtist(state);
  if (!artist) return null;

  const handle = state.handle ? `@${state.handle}` : null;
  const imageUrl = artist.imageUrl ?? null;
  const badge = preview?.isOpen && preview.isLoading ? 'Opening…' : 'Preview';
  const content = (
    <>
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt=''
          width={28}
          height={28}
          className='system-b-onboarding-profile-peek-avatar'
          unoptimized
        />
      ) : (
        <span
          className='system-b-onboarding-profile-peek-avatar system-b-onboarding-profile-peek-avatar-empty'
          aria-hidden
        />
      )}
      <span className='system-b-onboarding-profile-peek-copy min-w-0'>
        <span className='system-b-onboarding-profile-peek-name block truncate'>
          {artist.name}{' '}
        </span>
        {handle ? (
          <span className='system-b-onboarding-profile-peek-handle block truncate'>
            {handle}{' '}
          </span>
        ) : null}
      </span>
      <span className='system-b-onboarding-profile-peek-badge'>{badge}</span>
    </>
  );

  return (
    <div
      className={cn(
        'system-b-onboarding-profile-peek',
        preview && 'flex min-h-11 items-center px-1',
        className
      )}
      data-testid='onboarding-profile-peek-strip'
    >
      {preview ? (
        <Button
          type='button'
          variant='ghost'
          size='md'
          className='w-full justify-start [&>span]:w-full'
          aria-label={`Open Profile Preview: ${artist.name} ${handle ?? ''} ${badge}`}
          aria-haspopup={preview.isModal ? 'dialog' : undefined}
          aria-expanded={preview.isOpen}
          aria-controls={preview.id}
          aria-busy={preview.isOpen && preview.isLoading}
          data-rail-toggle='right'
          onClick={preview.open}
        >
          <span className='flex w-full min-w-0 items-center gap-2 text-left'>
            {content}
          </span>
        </Button>
      ) : (
        <div
          className='system-b-onboarding-profile-peek-inner'
          role='status'
          aria-label='Profile Preview'
        >
          {content}
        </div>
      )}
    </div>
  );
}
