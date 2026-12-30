'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import type { MouseEvent } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import { pluralize } from '@/lib/utils/pluralize';

export interface InboxAttentionLinkProps {
  /** Accessible name. App updates live in the shell's update pill. */
  readonly label: string;
  readonly itemId: string;
  readonly attention: string;
  readonly pendingCount?: number;
  readonly navigationPending?: boolean;
  readonly onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/** The rail's Home bell, used when the header does not own Home. */
export function InboxAttentionLink({
  label,
  itemId,
  attention,
  pendingCount,
  navigationPending = false,
  onClick,
}: InboxAttentionLinkProps) {
  const visibleCount =
    pendingCount === undefined ? null : Math.min(pendingCount, 99);
  return (
    <div className='relative shrink-0'>
      <Link
        href={APP_ROUTES.DASHBOARD}
        onClick={onClick}
        prefetch={false}
        aria-busy={navigationPending || undefined}
        aria-label={label}
        data-inbox-attention={attention}
        data-navigation-item-id={itemId}
        data-navigation-pending={navigationPending || undefined}
        className={cn(
          'relative flex size-7 shrink-0 items-center justify-center rounded-full text-secondary-token transition-colors duration-subtle ease-subtle hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:-inset-2 after:lg:hidden',
          navigationPending && 'bg-sidebar-accent-active text-primary-token'
        )}
      >
        <Bell
          className='size-(--app-shell-sidebar-icon-size)'
          aria-hidden='true'
        />
      </Link>
      {pendingCount !== undefined && pendingCount > 0 ? (
        <span
          role='status'
          aria-label={pluralize(pendingCount, 'pending item')}
          data-inbox-count
          // A count is not a status: neutral, with a hairline (Pen rail).
          className='pointer-events-none absolute -right-0.5 -top-0.5 flex min-w-3.5 h-3.5 items-center justify-center rounded-full bg-surface-2 ring-1 ring-inset ring-(--color-border-subtle) tabular-nums text-(length:--app-shell-sidebar-badge-font-size) font-medium text-secondary-token'
        >
          {visibleCount}
        </span>
      ) : null}
    </div>
  );
}
