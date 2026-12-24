'use client';

import { IconButton, Input } from '@jovie/ui';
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
          <div className='mr-(--app-shell-sidebar-inset) min-w-0 flex-1'>
            <Input
              id={inputId}
              type='text'
              role='searchbox'
              enterKeyHint='search'
              inputSize='sm'
              value={search.value}
              onChange={event => search.onChange(event.target.value)}
              onKeyDown={search.onKeyDown}
              placeholder={search.placeholder}
              autoComplete='off'
              spellCheck={false}
              trailing={
                search.value ? (
                  <IconButton
                    type='button'
                    variant='ghost'
                    size='xs'
                    onClick={() => search.onChange('')}
                    ariaLabel={`Clear ${search.label}`}
                  >
                    <X aria-hidden='true' />
                  </IconButton>
                ) : undefined
              }
            />
          </div>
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
          className='min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1'
          data-sidebar-contextual-list='true'
        >
          {children}
        </div>
      </div>
    </div>
  );
}
