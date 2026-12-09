'use client';

import { PlainButton } from '@jovie/ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DrawerActionRowProps {
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly trailing?: ReactNode;
  readonly onClick?: () => void;
  readonly className?: string;
  /**
   * Single-selection row (a revision or option list): pressed state is
   * exposed with `aria-pressed`, and the row keeps the selected surface
   * instead of relying on colour alone.
   */
  readonly selected?: boolean;
}

export function DrawerActionRow({
  icon,
  label,
  trailing,
  onClick,
  className,
  selected,
}: DrawerActionRowProps) {
  return (
    <PlainButton
      type='button'
      onClick={onClick}
      aria-pressed={selected}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex min-h-9 w-full items-center gap-2 rounded-full border border-transparent px-2.5 py-1.5 text-left text-xs text-secondary-token transition-[background-color,border-color,color,box-shadow] duration-subtle',
        'hover:border-(--app-shell-frame-seam) hover:bg-surface-1 hover:text-primary-token',
        'focus-visible:outline-none focus-visible:border-(--linear-border-focus) focus-visible:bg-surface-1 focus-visible:ring-1 focus-visible:ring-ring',
        selected && 'border-subtle bg-surface-1 text-primary-token',
        className
      )}
    >
      {icon ? <span className='shrink-0'>{icon}</span> : null}
      <span>{label}</span>
      {trailing ? <span className='ml-auto min-w-0'>{trailing}</span> : null}
    </PlainButton>
  );
}
