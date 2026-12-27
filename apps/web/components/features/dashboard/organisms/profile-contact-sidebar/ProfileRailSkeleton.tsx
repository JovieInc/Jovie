'use client';

import { useEffect, useState } from 'react';
import { LINEAR_SURFACE } from '@/features/dashboard/tokens';
import { cn } from '@/lib/utils';
import { PROFILE_SUMMARY_CLASSNAME } from './ProfileContactSidebarSections';
import { ProfileRailActivityView } from './ProfileRailActivity';

export function useProfileRailTimeout(waitingForPreview: boolean) {
  const [previewTimedOut, setPreviewTimedOut] = useState(false);
  useEffect(() => {
    if (!waitingForPreview) {
      setPreviewTimedOut(false);
      return;
    }
    const timer = globalThis.setTimeout(() => setPreviewTimedOut(true), 10_000);
    return () => globalThis.clearTimeout(timer);
  }, [waitingForPreview]);

  return previewTimedOut;
}

/**
 * Loading state of the read-only profile rail. It shares the summary's inset
 * class and mirrors each block's box (40px identity row, 32px share row, the stats section in its own loading state), so nothing
 * above the property sections moves when the preview data arrives.
 */
export function ProfileBentoSkeleton() {
  return (
    <div
      aria-hidden='true'
      className={PROFILE_SUMMARY_CLASSNAME}
      data-testid='profile-preview-summary-skeleton'
    >
      <div className='space-y-3'>
        <div className='flex items-start gap-3'>
          <div
            className='size-10 shrink-0 rounded-full skeleton'
            data-testid='profile-preview-skeleton-avatar'
          />
          <div className='flex h-10 min-w-0 flex-1 flex-col justify-center gap-2'>
            <div className='h-3 w-28 rounded skeleton' />
            <div className='h-2.5 w-16 rounded skeleton' />
          </div>
        </div>
        <div
          className='flex h-8 items-center gap-2'
          data-testid='profile-preview-skeleton-share-row'
        >
          <div className='h-8 min-w-0 flex-1 rounded-full skeleton' />
          <div className='h-8 w-32 shrink-0 rounded-full skeleton' />
        </div>
      </div>
      <ProfileRailActivityView data={undefined} loading />
    </div>
  );
}

/** Loading state of the tabbed profile editor (deep-linked `tab` mode). */
export function ProfileEditorSkeleton() {
  return (
    <div
      className='space-y-2.5 px-1.5 pb-1.5 pt-2 lg:px-0 lg:pb-0 lg:pt-0.5'
      data-testid='profile-editor-skeleton'
    >
      <div className='space-y-2.5 p-3'>
        <div className='grid grid-cols-2 gap-3'>
          {['views', 'clicks'].map(slot => (
            <div key={slot} className='space-y-1'>
              <div className='h-2 w-12 rounded skeleton' />
              <div className='h-4 w-8 rounded skeleton' />
            </div>
          ))}
        </div>
        <div className='h-8 rounded-full skeleton' />
      </div>
      <div className='flex items-center gap-1'>
        {[
          { id: 'social', width: 'w-14' },
          { id: 'music', width: 'w-14' },
          { id: 'earn', width: 'w-12' },
          { id: 'about', width: 'w-14' },
        ].map(tab => (
          <div
            key={tab.id}
            className={cn('h-7 rounded-full skeleton', tab.width)}
          />
        ))}
      </div>
      <div className={cn(LINEAR_SURFACE.drawerCardSm, 'space-y-2 p-2')}>
        {[1, 2, 3, 4, 5].map(i => (
          <div
            key={i}
            className='flex items-center gap-3 rounded-lg border border-subtle bg-surface-0 px-2.5 py-2'
          >
            <div className='h-8 w-8 shrink-0 rounded-lg skeleton' />
            <div className='h-4 flex-1 rounded skeleton' />
          </div>
        ))}
      </div>
    </div>
  );
}
