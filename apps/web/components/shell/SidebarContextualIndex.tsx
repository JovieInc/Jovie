'use client';

import type { ReactNode } from 'react';
import type { ShellContextualSearch } from '@/contexts/ShellSidebarOverrideContext';
import { SidebarSearchRow } from './SidebarSearchRow';

/**
 * Contextual index inside the sidebar's own footprint (JOV-17988 pilot).
 *
 * The shared search row (the page's filter) spans the sidebar between the same
 * edges as the list, exactly where every other screen puts global search.
 * Below it the global icons and the page's rows share one row pitch, so every
 * row sits on an icon's line. The sidebar width never changes, so switching in
 * and out does not move the rail.
 */
export function SidebarContextualIndex({
  search,
  nav,
  children,
}: Readonly<{
  search?: ShellContextualSearch;
  nav: ReactNode;
  children: ReactNode;
}>) {
  return (
    <div
      className='flex min-h-0 flex-1 flex-col'
      data-sidebar-contextual-index='true'
    >
      <SidebarSearchRow search={search} />
      <div className='flex min-h-0 flex-1'>
        <div
          className='group w-(--sidebar-width-icon) shrink-0'
          data-collapsible='icon'
          data-sidebar-contextual-rail='true'
        >
          {nav}
        </div>
        <div
          className='min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pe-(--sidebar-contextual-edge)'
          data-sidebar-contextual-list='true'
        >
          {children}
        </div>
      </div>
    </div>
  );
}
