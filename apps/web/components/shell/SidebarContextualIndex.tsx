'use client';

import { Search, X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { ShellContextualSearch } from '@/contexts/ShellSidebarOverrideContext';

/**
 * Contextual index inside the sidebar's own footprint (JOV-17988 pilot).
 *
 * One search row spans the full sidebar width with its magnifier on the global
 * icon column's centre line. Below it the global navigation keeps its fixed
 * icon column and the page's list fills the label area. The sidebar width
 * never changes, so switching in and out of the index does not move the rail.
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
  const inputId = useId();

  return (
    <div
      className='flex min-h-0 flex-1 flex-col'
      data-sidebar-contextual-index='true'
    >
      {search ? (
        <div
          className='flex h-9 shrink-0 items-center'
          data-sidebar-contextual-search='true'
        >
          <label
            htmlFor={inputId}
            className='-mr-1.5 flex w-(--sidebar-width-icon) shrink-0 justify-center'
          >
            <Search
              className='size-3.5 text-sidebar-item-icon'
              aria-hidden='true'
            />
            <span className='sr-only'>{search.label}</span>
          </label>
          <input
            id={inputId}
            type='search'
            value={search.value}
            onChange={event => search.onChange(event.target.value)}
            onKeyDown={search.onKeyDown}
            placeholder={search.placeholder}
            autoComplete='off'
            spellCheck={false}
            className='h-8 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-app text-sidebar-item-foreground outline-none placeholder:text-tertiary-token [&::-webkit-search-cancel-button]:hidden'
          />
          {search.value ? (
            <button
              type='button'
              onClick={() => search.onChange('')}
              aria-label={`Clear ${search.label}`}
              className='focus-ring-themed press mr-(--app-shell-sidebar-inset) inline-flex size-6 shrink-0 items-center justify-center rounded-md text-sidebar-item-icon hover:text-sidebar-item-foreground'
            >
              <X className='size-3.5' aria-hidden='true' />
            </button>
          ) : (
            <span className='mr-(--app-shell-sidebar-inset)' />
          )}
        </div>
      ) : null}
      <div className='flex min-h-0 flex-1'>
        <div
          className='group w-(--sidebar-width-icon) shrink-0 overflow-hidden'
          data-collapsible='icon'
          data-sidebar-contextual-rail='true'
        >
          {nav}
        </div>
        <div
          className='min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          data-sidebar-contextual-list='true'
        >
          {children}
        </div>
      </div>
    </div>
  );
}
