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
        className='focus-ring-themed flex min-h-18 items-center gap-2 rounded-(--app-shell-sidebar-floating-radius) p-1.5 text-xs text-primary-token'
        href={CLAIM_STATUS_HREF}
        prefetch={false}
        data-testid='claim-status-link'
      >
        <span
          aria-hidden
          className='relative grid size-15 shrink-0 place-items-center'
        >
          <span
            className='absolute inset-0 rounded-full [mask:radial-gradient(closest-side,transparent_92%,black_94%)]'
            style={{
              background: `conic-gradient(${done ? 'currentColor' : 'var(--color-accent-blue)'} ${progress}%, transparent 0)`,
            }}
          />
          {avatar ? (
            <Image
              unoptimized
              alt=''
              width={52}
              height={52}
              src={avatar}
              className='size-13 rounded-full object-cover'
            />
          ) : (
            <span className='grid size-13 place-items-center rounded-full bg-surface-2 text-lg'>
              {handle?.slice(0, 1).toUpperCase()}
            </span>
          )}
        </span>
        <span className='flex min-w-0 flex-1 flex-col leading-4.5'>
          <span className='text-secondary-token'>{caption}</span>
          <strong className='text-(length:--linear-caption-size) font-semibold'>
            {title}
          </strong>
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
