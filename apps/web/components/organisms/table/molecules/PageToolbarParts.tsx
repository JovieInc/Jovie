'use client';

// @coverage-via apps/web/tests/unit/components/table/PageToolbarParts.test.tsx
import { Button, IconButton } from '@jovie/ui';
import { X } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import {
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_ICON_STROKE_WIDTH,
} from '@/components/molecules/page-toolbar-classes';
import { cn } from '@/lib/utils';

/**
 * Canonical page toolbar anatomy, left to right:
 *   tabs | filters (filter button, applied chips) meta ... view | actions primary
 * Every control is 28px (h-7) so the bar renders at 40px; groups are split by
 * a 1x16px divider and nothing else. One primary action, always last.
 * Pen: docs/design-system/pen-briefs/page-toolbar.md.
 */

export const PAGE_TOOLBAR_DIVIDER_CLASS =
  'mx-1 h-4 w-px shrink-0 bg-(--linear-border-subtle)';

export const PAGE_TOOLBAR_GROUP_CLASS = 'flex shrink-0 items-center gap-1';

export const PAGE_TOOLBAR_FILTER_CHIP_CLASS =
  'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-subtle bg-transparent pl-2.5 pr-0.5 text-2xs font-caption font-[540] tracking-tight';

export function PageToolbarDivider({
  className,
}: {
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden='true'
      data-page-toolbar-divider=''
      className={cn(PAGE_TOOLBAR_DIVIDER_CLASS, className)}
    />
  );
}

interface PageToolbarFilterChipProps {
  /** The field the filter applies to, e.g. "Status". */
  readonly field: string;
  /** The applied value, e.g. "Released". */
  readonly value: ReactNode;
  /** Removes this filter. */
  readonly onRemove: () => void;
  readonly className?: string;
}

/**
 * An applied filter. Outlined so it never reads as a tab (tabs fill when
 * active) and never as a suggestion (suggestions are quiet ghost text).
 */
export function PageToolbarFilterChip({
  field,
  value,
  onRemove,
  className,
}: PageToolbarFilterChipProps) {
  return (
    <span
      data-page-toolbar-filter-chip=''
      className={cn(PAGE_TOOLBAR_FILTER_CHIP_CLASS, className)}
    >
      <span className='text-tertiary-token'>{field}</span>
      <span aria-hidden='true' className='text-tertiary-token'>
        ·
      </span>
      <span className='text-primary-token'>{value}</span>
      <IconButton
        variant='inline'
        size='xs'
        ariaLabel={`Remove ${field} filter`}
        onClick={onRemove}
        className='shrink-0'
      >
        <X
          className={PAGE_TOOLBAR_ICON_CLASS}
          strokeWidth={PAGE_TOOLBAR_ICON_STROKE_WIDTH}
          aria-hidden='true'
        />
      </IconButton>
    </span>
  );
}

interface PageToolbarPrimaryActionProps
  extends Omit<
    ComponentProps<typeof Button>,
    'children' | 'variant' | 'size' | 'type'
  > {
  readonly label: ReactNode;
  readonly icon?: ReactNode;
}

/**
 * The one primary action on a toolbar. Same 28px height as every control.
 * Size the icon with PAGE_TOOLBAR_ICON_CLASS; Button owns its own spacing.
 */
export function PageToolbarPrimaryAction({
  label,
  icon,
  className,
  ...buttonProps
}: PageToolbarPrimaryActionProps) {
  return (
    <Button
      type='button'
      variant='primary'
      size='sm'
      data-page-toolbar-primary=''
      {...buttonProps}
      className={cn('shrink-0', className)}
    >
      {icon}
      <span>{label}</span>
    </Button>
  );
}
