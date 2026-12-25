'use client';

import { IconButton, Input } from '@jovie/ui';
import { Search, X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { ShellContextualSearch } from '@/contexts/ShellSidebarOverrideContext';

/**
 * Contextual index inside the sidebar's own footprint (JOV-17988 pilot).
 *
 * One search field spans the sidebar between the same edges as the list, with
 * its magnifier inside the field on the global icon column's centre line and
 * its text where the list's rows start. Below it the global icons and the
 * page's rows share one row pitch, so every row sits on an icon's line. The
 * sidebar width never changes, so switching in and out does not move the rail.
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
          className='flex h-9 shrink-0 items-center px-(--sidebar-contextual-edge)'
          data-sidebar-contextual-search='true'
        >
          <div className='relative min-w-0 flex-1'>
            <label
              htmlFor={inputId}
              className='pointer-events-none absolute inset-y-0 start-0 z-10 flex w-(--sidebar-contextual-icon-column) items-center justify-center'
            >
              <Search
                className='size-3.5 text-sidebar-item-icon'
                aria-hidden='true'
              />
              <span className='sr-only'>{search.label}</span>
            </label>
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
