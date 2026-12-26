'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  APP_ROUTES,
  buildSpotifyCatalogConnectionRoute,
} from '@/constants/routes';
import { RELEASE_IMPORT } from '@/lib/creator/segment-registry';
import { LibraryMediaThumbnail } from './LibraryMediaThumbnail';
import type { LibraryReleaseAsset } from './library-data';

export function LastSeen({
  updatedAt,
  count,
}: {
  readonly updatedAt: number;
  readonly count: number;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - updatedAt) / 60000));
  const age =
    minutes === 0
      ? 'just now'
      : new Intl.RelativeTimeFormat('en').format(-minutes, 'minute');
  return (
    <p role='status' className='px-4 py-2 text-xs text-tertiary-token'>
      Last seen {age}: {count}{' '}
      {count === 1 ? RELEASE_IMPORT.singular : RELEASE_IMPORT.plural}
    </p>
  );
}

export function SingleRelease({
  asset,
  meta,
  onInspect,
  onBrowse,
}: {
  readonly meta: string;
  readonly asset: LibraryReleaseAsset;
  readonly onInspect: () => void;
  readonly onBrowse: () => void;
}) {
  return (
    <section
      className='mx-auto w-full max-w-xl px-5 py-12'
      aria-label={RELEASE_IMPORT.title}
    >
      <div className='flex items-center gap-4'>
        <div className='size-20 shrink-0 sm:size-32'>
          <LibraryMediaThumbnail asset={asset} size='card' />
        </div>
        <div className='min-w-0'>
          <p className='text-xs text-tertiary-token'>Out now</p>
          <h2 className='line-clamp-2 break-words text-lg font-normal text-balance text-primary-token'>
            {asset.title}
          </h2>
          <p className='text-app text-tertiary-token'>
            {asset.artist} · {meta}
          </p>
          <div className='mt-3 flex flex-wrap gap-1'>
            <Button asChild size='sm'>
              <Link href={asset.smartLinkPath}>Open Page</Link>
            </Button>
            <Button asChild size='sm' variant='ghost'>
              <Link href={APP_ROUTES.RELEASES}>Add Another</Link>
            </Button>
          </div>
        </div>
      </div>
      <h3 className='mt-8 text-balance text-xs text-tertiary-token'>
        {RELEASE_IMPORT.thisWeek}
      </h3>
      <ul className='text-app text-secondary-token'>
        <li className='flex min-h-10 items-center'>
          <Button variant='ghost' size='sm' onClick={onInspect}>
            {RELEASE_IMPORT.review}
          </Button>
        </li>
      </ul>
      <h3 className='mt-5 text-balance text-xs text-tertiary-token'>Next</h3>
      <ul className='text-app text-secondary-token'>
        <li className='flex min-h-10 items-center'>
          <Button variant='ghost' size='sm' onClick={onBrowse}>
            Show In Table
          </Button>
        </li>
      </ul>
    </section>
  );
}

export function LibraryFirstAction({
  canSyncSpotify,
  isSyncing,
  onSyncSpotify,
  testId,
}: {
  readonly canSyncSpotify: boolean;
  readonly isSyncing: boolean;
  readonly onSyncSpotify: () => void;
  readonly testId?: string;
}) {
  if (!canSyncSpotify) {
    return (
      <Button asChild size='sm'>
        <Link href={buildSpotifyCatalogConnectionRoute()}>
          {RELEASE_IMPORT.action}
        </Link>
      </Button>
    );
  }

  return (
    <Button
      type='button'
      size='sm'
      disabled={isSyncing}
      onClick={onSyncSpotify}
      data-testid={testId}
    >
      {isSyncing ? RELEASE_IMPORT.pending : RELEASE_IMPORT.action}
    </Button>
  );
}
