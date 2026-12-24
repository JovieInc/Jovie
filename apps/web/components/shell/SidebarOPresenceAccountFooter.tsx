'use client';

import type { ReactNode, RefObject } from 'react';
export const SIDEBAR_O_PRESENCE_TEST_ID = 'sidebar-o-presence';

export interface SidebarOPresenceAccountFooterProps {
  readonly footerRef: RefObject<HTMLDivElement | null>;
  readonly visiblePlayer: ReactNode;
  readonly account: ReactNode;
  readonly statusLabel: ReactNode;
}

/**
 * The sidebar's bottom row: one button that shows the Jovie logo and opens
 * the account menu (Tim, Dec 24). The avatar lives only inside that menu.
 */
export function SidebarOPresenceAccountFooter({
  footerRef,
  visiblePlayer,
  account,
  statusLabel,
}: SidebarOPresenceAccountFooterProps) {
  return (
    <div
      ref={footerRef}
      data-sidebar-footer-row=''
      className='sidebar-identity-footer px-0'
    >
      {visiblePlayer}
      {account}
      <span role='status' className='sr-only'>
        {statusLabel}
      </span>
    </div>
  );
}
