'use client';

import { CompositeField, HostDrawnInput, IconButton } from '@jovie/ui';
import { Search, X } from 'lucide-react';
import { useCallback } from 'react';
import { cn } from '@/lib/utils';

interface FilterSearchInputProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onClear: () => void;
  readonly placeholder?: string;
  readonly inputRef?: React.RefObject<HTMLInputElement | null>;
  /** Called when Escape is pressed with no search value */
  readonly onEscape?: () => void;
  readonly className?: string;
}

/**
 * Search inside a filter dropdown submenu. Uses the same CompositeField +
 * HostDrawnInput contract as AppSearchField so focus is one radius-following
 * ring, never border + ring on the inner control.
 */
export function FilterSearchInput({
  value,
  onChange,
  onClear,
  placeholder = 'Search...',
  inputRef,
  onEscape,
  className,
}: FilterSearchInputProps) {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        if (value) {
          e.preventDefault();
          e.stopPropagation();
          onClear();
        } else if (onEscape) {
          onEscape();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const container = (e.target as HTMLElement).closest(
          '[data-radix-menu-content], [data-filter-options-scope]'
        );
        const firstItem = container?.querySelector(
          'button[data-filter-item]'
        ) as HTMLElement;
        firstItem?.focus();
      }
    },
    [value, onClear, onEscape]
  );

  return (
    <CompositeField
      shape='md'
      size='sm'
      surface='field'
      data-filter-search-input=''
      className={cn('w-full min-w-0', className)}
    >
      <Search
        className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
        aria-hidden='true'
      />
      <HostDrawnInput
        ref={inputRef}
        type='text'
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label={placeholder}
        className='min-w-0 flex-1'
      />
      {value ? (
        <IconButton
          size='xs'
          variant='inline'
          onClick={onClear}
          ariaLabel='Clear Search'
          className='shrink-0'
        >
          <X className='h-3 w-3' />
        </IconButton>
      ) : null}
    </CompositeField>
  );
}
