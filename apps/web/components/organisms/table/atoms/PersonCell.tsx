'use client';

import { LoadingSkeleton } from '@jovie/ui';
import Link from 'next/link';
import React from 'react';
import { Avatar } from '@/components/molecules/Avatar';
import { cn } from '../table.styles';

export interface PersonCellProps {
  readonly seed?: string | null;
  readonly avatarName?: string | null;
  readonly avatarSize?: 'sm' | 'sidebar';
  /** Name shown in the row and the default source of initials. */
  readonly name: string;
  readonly nameHref?: string;
  /** One quiet fact after the name (handle, email, company, role). */
  readonly secondary?: React.ReactNode;
  /** Photo URL. Missing or broken photos fall back to initials. */
  readonly avatarUrl?: string | null;
  readonly verified?: boolean;
  /** Unidentified person: the face shows a neutral mark, not the label's initials. */
  readonly anonymous?: boolean;
  /** Small trailing slot for a status glyph or badge. */
  readonly trailing?: React.ReactNode;
  readonly className?: string;
}

/**
 * The one identity cell for people tables (audience, contacts, creators,
 * users, investors). A 20px face, the name, and one secondary fact on a single
 * line, so it fits the 32px `dense` row mode without wrapping.
 */
export const PersonCell = React.memo(function PersonCell({
  name,
  seed,
  avatarName = name,
  avatarSize = 'sm',
  nameHref,
  secondary,
  avatarUrl,
  verified = false,
  anonymous = false,
  trailing,
  className,
}: PersonCellProps) {
  return (
    <div
      className={cn('flex min-w-0 items-center gap-2', className)}
      data-table-person-cell=''
    >
      <Avatar
        seed={seed}
        src={avatarUrl}
        alt=''
        name={anonymous ? undefined : (avatarName ?? undefined)}
        size={avatarSize}
        verified={verified}
      />
      {/* Clamp, never nowrap (cells inherit nowrap): auto-layout tables size
          columns from min-content, and nowrap text widens the table past its
          scroller so focusing a trailing action scrolls the face away. */}
      <span className='min-w-0 line-clamp-1 whitespace-normal break-all'>
        <span className='system-b-table-primary-text font-medium text-primary-token'>
          {nameHref ? (
            <Link href={nameHref} onClick={event => event.stopPropagation()}>
              {name}
            </Link>
          ) : (
            name
          )}
        </span>
        {secondary ? (
          <span className='ml-1.5 text-tertiary-token'>{secondary}</span>
        ) : null}
      </span>
      {trailing ? <span className='ml-auto shrink-0'>{trailing}</span> : null}
    </div>
  );
});

/**
 * Loading geometry for PersonCell: the same 20px face and one name line.
 * Canonical LoadingSkeleton supplies the loading attributes without announcing
 * again; table CSS reserves each placeholder's geometry.
 */
export function PersonCellSkeleton({ width }: Readonly<{ width?: string }>) {
  return (
    <div className='flex items-center gap-2' style={{ width }} aria-hidden>
      <div className='system-b-table-skeleton-person-face shrink-0'>
        <LoadingSkeleton announce={false} height='h-5' rounded='full' />
      </div>
      <div className='system-b-table-skeleton-person-name'>
        <LoadingSkeleton announce={false} height='h-3' />
      </div>
    </div>
  );
}
