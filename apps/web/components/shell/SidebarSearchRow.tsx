'use client';

import { IconButton, Input } from '@jovie/ui';
import { Search, X } from 'lucide-react';
import { useId } from 'react';
import type { ShellContextualSearch } from '@/contexts/ShellSidebarOverrideContext';
import { HeaderSearchSurfaceFromContext } from './HeaderSearchSurfaceFromContext';
import { SIDEBAR_SEARCH_MAGNIFIER_SLOT_CLASS } from './sidebar-optical';

/**
 * The sidebar's first row on every desktop screen (JOV-16959): one search,
 * full width, with its magnifier on the global icon column's centre line and
 * its text where rows start. A page with a contextual index passes its filter;
 * every other screen gets the global search, which opens the same palette as
 * ⌘K. Folded, only the magnifier stays, so the icons below never move.
 */
export function SidebarSearchRow({
  search,
}: Readonly<{ search?: ShellContextualSearch }>) {
  return (
    <div
      className='flex h-(--sidebar-search-height) shrink-0 items-center px-(--sidebar-contextual-edge)'
      data-sidebar-search-row={search ? 'filter' : 'global'}
      data-sidebar-contextual-search={search ? 'true' : undefined}
    >
      <div className='relative min-w-0 flex-1'>
        {search ? (
          <FilterField search={search} />
        ) : (
          <HeaderSearchSurfaceFromContext field />
        )}
      </div>
    </div>
  );
}

function FilterField({ search }: Readonly<{ search: ShellContextualSearch }>) {
  const inputId = useId();
  return (
    <>
      <label htmlFor={inputId} className={SIDEBAR_SEARCH_MAGNIFIER_SLOT_CLASS}>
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
    </>
  );
}
