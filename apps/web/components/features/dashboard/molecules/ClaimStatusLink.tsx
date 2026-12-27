'use client';

import { IconButton } from '@jovie/ui';
import { ChevronRight, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ArtistProofStage } from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { useReviewTime } from '@/lib/claim/ReviewTime';

interface Props {
  readonly stage: ArtistProofStage;
  readonly sentAt?: string | undefined;
  readonly handle?: string | undefined;
  readonly avatar?: string | null | undefined;
  readonly profileId?: string | undefined;
}
export function ClaimStatusLink({
  stage,
  sentAt,
  handle,
  avatar,
  profileId,
}: Props) {
  const done = stage === 'approved';
  const key = done && profileId ? 'claim-confirmed:' + profileId : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (key && localStorage.getItem(key)) setDismissed(key);
    } catch {
      /* Storage may be blocked. */
    }
  }, [key]);
  const time = useReviewTime(stage === 'being_checked' ? sentAt : undefined);
  if (key && key === dismissed) return null;
  const [caption, title, detail, progress] = (
    {
      proof_needed: [
        'One step left',
        'Confirm it’s you',
        'Your page goes public',
        50,
      ],
      being_checked: [
        time ? 'By ' + time : sentAt ? 'Taking longer' : 'In review',
        'Checking it’s you',
        'Leave the line up',
        75,
      ],
      more_proof_needed: [
        'We looked',
        'We need a new line',
        'Paste it to finish',
        50,
      ],
      not_confirmed: [
        'We looked',
        'We couldn’t confirm it',
        'See what you can do',
        0,
      ],
      approved: ['Confirmed', 'Your page is public', 'jov.ie/' + handle, 100],
    } as const
  )[stage];
  return (
    <div className='relative mx-3 mb-2 rounded-(--app-shell-sidebar-floating-radius) bg-surface-1 ring-1 ring-inset ring-on-media/10'>
      <Link
        className='focus-ring-themed flex items-center gap-2 rounded-(--app-shell-sidebar-floating-radius) p-2 text-xs text-primary-token'
        href={CLAIM_STATUS_HREF}
        prefetch={false}
        data-testid='claim-status-link'
      >
        <span
          aria-hidden
          className='relative grid size-14 shrink-0 place-items-center'
        >
          <svg
            aria-hidden='true'
            viewBox='0 0 56 56'
            className='absolute inset-0 -rotate-90'
          >
            <circle
              cx='28'
              cy='28'
              r='27'
              fill='none'
              stroke={done ? 'currentColor' : 'var(--color-accent-blue)'}
              strokeWidth='2'
              pathLength='100'
              strokeDasharray={`${progress} 100`}
            />
          </svg>
          {avatar ? (
            <Image
              unoptimized
              alt=''
              width={52}
              height={52}
              src={avatar}
              className='size-12 rounded-full object-cover'
            />
          ) : (
            <span className='grid size-12 place-items-center rounded-full bg-surface-2 text-lg'>
              {handle?.slice(0, 1).toUpperCase()}
            </span>
          )}
        </span>
        <span className='flex min-w-0 flex-1 flex-col leading-5'>
          <span className='text-secondary-token'>{caption}</span>
          <strong className='text-xs font-semibold'>{title}</strong>
          <span className='truncate text-secondary-token'>{detail}</span>
        </span>
        {done ? (
          <span className='w-4' />
        ) : (
          <ChevronRight aria-hidden className='size-4 text-secondary-token' />
        )}
      </Link>
      {done && key && (
        <IconButton
          size='sm'
          variant='ghost'
          type='button'
          className='absolute end-1 top-1'
          ariaLabel='Dismiss Confirmation'
          onClick={() => {
            setDismissed(key);
            try {
              localStorage.setItem(key, '1');
            } catch {
              /* Keep dismissed for this visit. */
            }
          }}
        >
          <X aria-hidden className='size-4' />
        </IconButton>
      )}
    </div>
  );
}
