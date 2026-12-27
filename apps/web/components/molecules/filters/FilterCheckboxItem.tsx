'use client';

import { MENU_CHECK_SLOT, MENU_ITEM_BASE, PlainButton } from '@jovie/ui';
import { Check } from 'lucide-react';
import { type ReactNode, useCallback } from 'react';

interface FilterCheckboxItemProps {
  readonly role?: 'checkbox' | 'menuitemcheckbox';
  readonly label: string;
  readonly icon?: ReactNode;
  readonly count?: number;
  readonly checked: boolean;
  readonly onCheckedChange: () => void;
  /** Ref to the search input to return focus on ArrowUp from first item */
  readonly searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function FilterCheckboxItem({
  role = 'menuitemcheckbox',
  label,
  icon,
  count,
  checked,
  onCheckedChange,
  searchInputRef,
}: FilterCheckboxItemProps) {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = (e.target as HTMLElement)
          .nextElementSibling as HTMLElement;
        if (next?.hasAttribute('data-filter-item')) {
          next.focus();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = (e.target as HTMLElement)
          .previousElementSibling as HTMLElement;
        if (prev?.hasAttribute('data-filter-item')) {
          prev.focus();
        } else {
          // At first item, go back to search input
          searchInputRef?.current?.focus();
        }
      } else if (e.key === 'Escape' && searchInputRef) {
        e.preventDefault();
        e.stopPropagation();
        // Return focus to search input on Escape
        searchInputRef?.current?.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onCheckedChange();
      }
    },
    [onCheckedChange, searchInputRef]
  );
  return (
    <PlainButton
      type='button'
      aria-checked={checked}
      data-filter-item
      data-menu-row
      data-selected={checked ? 'true' : undefined}
      role={role}
      onClick={e => {
        e.preventDefault();
        e.stopPropagation();
        onCheckedChange();
      }}
      onKeyDown={handleKeyDown}
      className={`${MENU_ITEM_BASE} w-full`}
    >
      {icon}
      <span className='min-w-0 flex-1 truncate text-left'>{label}</span>{' '}
      <span data-menu-trailing className='flex items-center gap-2'>
        {count !== undefined && (
          <span className='text-3xs tabular-nums text-tertiary-token'>
            {count}
          </span>
        )}
        <span className={MENU_CHECK_SLOT}>
          {checked && <Check aria-hidden='true' />}
        </span>
      </span>
    </PlainButton>
  );
}
