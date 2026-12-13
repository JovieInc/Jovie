'use client';

import { IconButton } from '@jovie/ui';
import type { ReactNode } from 'react';
import { Icon } from '@/components/atoms/Icon';

interface ActiveFilterPillProps {
  readonly groupLabel: string;
  readonly values: string[];
  readonly icon?: ReactNode;
  readonly onClear: () => void;
}

export function ActiveFilterPill({
  groupLabel,
  values,
  icon,
  onClear,
}: ActiveFilterPillProps) {
  if (values.length === 0) return null;

  const displayValue =
    values.length > 1 ? `${values.length} selected` : values[0];

  return (
    <div className='flex min-w-0 max-w-full items-center gap-0.5 rounded-md border border-(--app-shell-frame-seam) bg-(--app-shell-content-surface) text-2xs'>
      <div className='flex min-w-0 items-center gap-1 py-1 ps-2 pe-0.5'>
        {icon && (
          <span className='flex h-3.5 w-3.5 shrink-0 items-center justify-center text-tertiary-token'>
            {icon}
          </span>
        )}
        <span className='shrink-0 whitespace-nowrap text-tertiary-token'>
          {groupLabel}
        </span>
        <span className='shrink-0 whitespace-nowrap text-tertiary-token'>
          is
        </span>
        {/* The AA accent-purple text token keeps the violet family while
            clearing WCAG AA on the content surface (the previous
            linear-accent violet measured ~3.4:1; axe color-contrast). */}
        <span
          dir='auto'
          className='truncate font-caption text-(--color-accent-purple-text)'
        >
          {displayValue}
        </span>
      </div>
      <IconButton
        size='xs'
        variant='inline'
        fade='visible'
        onClick={onClear}
        aria-label={`Clear ${groupLabel} filter`}
      >
        <Icon name='X' className='h-3 w-3 text-tertiary-token' />
      </IconButton>
    </div>
  );
}
