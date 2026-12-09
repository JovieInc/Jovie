'use client';

import Link from 'next/link';
import type { ReactNode, RefObject } from 'react';
import { cn } from '@/lib/utils';
import {
  SIDEBAR_ENTRY_ICON_SLOT_CLASS,
  SIDEBAR_ENTRY_ROW_CLASS,
} from './sidebar-optical';
export const SIDEBAR_O_PRESENCE_TEST_ID = 'sidebar-o-presence';

export interface SidebarOPresenceAccountFooterProps {
  readonly footerRef: RefObject<HTMLDivElement | null>;
  readonly href: string;
  readonly glyph: ReactNode;
  readonly visiblePlayer: ReactNode;
  readonly account: ReactNode;
  readonly statusLabel: ReactNode;
}

export function SidebarOPresenceAccountFooter({
  footerRef,
  href,
  glyph,
  visiblePlayer,
  account,
  statusLabel,
}: SidebarOPresenceAccountFooterProps) {
  return (
    <div
      ref={footerRef}
      data-sidebar-o-presence=''
      data-testid={SIDEBAR_O_PRESENCE_TEST_ID}
      data-shell-audio-surface={visiblePlayer ? 'sidebar-compact' : undefined}
      data-sidebar-footer-row=''
      className='sidebar-identity-footer px-0'
    >
      {visiblePlayer}
      <div className={cn(SIDEBAR_ENTRY_ROW_CLASS, 'grid w-full items-center')}>
        <Link
          href={href}
          prefetch={false}
          aria-label='Open Chat'
          data-sidebar-o-button=''
          className={cn(
            SIDEBAR_ENTRY_ICON_SLOT_CLASS,
            'col-start-1 text-primary-token outline-none hover:text-primary-token focus-visible:ring-2 focus-visible:ring-sidebar-ring'
          )}
        >
          {glyph}
        </Link>
      </div>
      {account}
      <span role='status' className='sr-only'>
        {statusLabel}
      </span>
    </div>
  );
}
