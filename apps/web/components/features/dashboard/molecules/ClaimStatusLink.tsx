'use client';

import { IconButton } from '@jovie/ui';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { readOwnRefundAction } from '@/app/claim/status/actions';
import { Avatar } from '@/components/molecules/Avatar';
import { AvatarProgressRing } from '@/components/molecules/AvatarProgressRing';
import { sidebarView } from '@/lib/billing/offer/paid';
import type { ArtistProofStage } from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { useReviewTime } from '@/lib/claim/ReviewTime';
import type { ClaimRefundStatus } from '@/lib/stripe/claim-rejection-refund';

interface Props {
  readonly paid?: boolean;
  readonly checkRefund?: boolean;
  readonly badge?: boolean;
  readonly stage: ArtistProofStage;
  readonly sentAt?: string | undefined;
  readonly handle?: string | undefined;
  readonly avatar?: string | null | undefined;
  readonly profileId?: string | undefined;
}
export function ClaimStatusLink(props: Props) {
  const { stage, paid, checkRefund, badge, sentAt, handle, avatar, profileId } =
    props;
  const done = stage === 'approved';
  const key =
    done && profileId
      ? (badge && paid ? 'badge-confirmed:' : 'claim-confirmed:') + profileId
      : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (key && localStorage.getItem(key)) setDismissed(key);
    } catch {
      /* Storage may be blocked. */
    }
  }, [key]);
  const time = useReviewTime(stage === 'being_checked' ? sentAt : undefined);
  const [refund, setRefund] = useState<ClaimRefundStatus>();
  useEffect(() => {
    if (!paid || !checkRefund || !profileId || stage !== 'not_confirmed')
      return;
    let current = true;
    void readOwnRefundAction(profileId)
      .then(value => {
        if (current) setRefund(value);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [paid, checkRefund, profileId, stage]);
  if (key && key === dismissed) return null;
  const [caption, title, detail, progress] = sidebarView(
    time,
    !!sentAt,
    'jov.ie/' + handle,
    paid && checkRefund ? refund : undefined,
    paid && badge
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
          <Avatar src={avatar ?? null} alt='' name={handle ?? ''} size='xl' />
          <AvatarProgressRing size={56} status='idle' progress={progress} />
        </span>
        <span className='flex min-w-0 flex-1 flex-col leading-normal'>
          <span className='text-secondary-token'>{caption}</span>
          <strong className='text-xs font-semibold'>{title}</strong>
          <span className='truncate text-secondary-token'>{detail}</span>
        </span>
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
