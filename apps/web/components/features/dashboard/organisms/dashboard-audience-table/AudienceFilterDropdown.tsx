'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@jovie/ui';
import { Filter } from 'lucide-react';
import { type ReactNode, useCallback } from 'react';
import { FilterCheckboxItem } from '@/components/molecules/filters/FilterCheckboxItem';
import { PAGE_TOOLBAR_ICON_CLASS } from '@/components/molecules/page-toolbar-classes';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import type { AudienceFilters } from './types';

type SegmentId =
  | 'highIntent'
  | 'returning'
  | 'frequent'
  | 'recent24h'
  | 'touringCity'
  | 'alertsOn';

const SEGMENT_OPTIONS: readonly {
  id: SegmentId;
  label: string;
  iconName: string;
}[] = [
  { id: 'alertsOn', label: 'Alerts On', iconName: 'Bell' },
  { id: 'highIntent', label: 'High Intent', iconName: 'Bolt' },
  { id: 'returning', label: 'Returning', iconName: 'RefreshCw' },
  // ui-casing-allow: numeric visit count (Found === Expected)
  { id: 'frequent', label: '3+ Visits', iconName: 'RefreshCw' },
  // ui-casing-allow: 24h period (Found === Expected)
  { id: 'recent24h', label: 'Last 24h', iconName: 'AlarmClock' },
  { id: 'touringCity', label: 'Touring City', iconName: 'MapPin' },
];

interface AudienceFilterDropdownProps {
  readonly leading?: ReactNode;
  readonly mobileActions?: ReactNode;
  readonly children?: ReactNode;
  readonly filters: AudienceFilters;
  readonly onFiltersChange: (filters: AudienceFilters) => void;
  readonly buttonClassName?: string;
  readonly iconOnly?: boolean;
}

export function AudienceFilterDropdown({
  children,
  leading,
  mobileActions,
  filters,
  onFiltersChange,
  buttonClassName,
  iconOnly = true,
}: Readonly<AudienceFilterDropdownProps>) {
  const handleSegmentToggle = useCallback(
    (id: SegmentId) => {
      const newSegments = filters.segments.includes(id)
        ? filters.segments.filter(segment => segment !== id)
        : [...filters.segments, id];

      onFiltersChange({ ...filters, segments: newSegments });
    },
    [filters, onFiltersChange]
  );

  const mobile = useBreakpointDown('md');
  const active = filters.segments.length > 0;
  const clearText = 'Clear All Filters';
  const keepOpen = (event: Event) => event.preventDefault();
  const clear = () => onFiltersChange({ segments: [] });
  const trigger = (
    <Button
      type='button'
      variant='ghost'
      size={iconOnly ? 'icon-sm' : 'sm'}
      className={buttonClassName}
      aria-label='Filter'
      aria-pressed={active}
    >
      <Filter className={PAGE_TOOLBAR_ICON_CLASS} aria-hidden='true' />
      {!iconOnly && 'Filter'}
    </Button>
  );
  const options = SEGMENT_OPTIONS.map(({ id, label }) => {
    const props = {
      checked: filters.segments.includes(id),
      onCheckedChange: () => handleSegmentToggle(id),
    };
    return mobile ? (
      <FilterCheckboxItem role='checkbox' key={id} label={label} {...props} />
    ) : (
      <DropdownMenuCheckboxItem key={id} {...props} onSelect={keepOpen}>
        {label}
      </DropdownMenuCheckboxItem>
    );
  });
  return mobile ? (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side='bottom'
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          if (event.target instanceof HTMLElement) event.target.focus();
        }}
      >
        <SheetTitle>Filter Audience</SheetTitle>
        <fieldset aria-label='Segments'>{options}</fieldset>
        {active && (
          <Button variant='ghost' onClick={clear}>
            {clearText}
          </Button>
        )}
        <div className='grid [&_button]:border-0 [&_button]:h-8 [&_button]:w-full [&_button]:justify-start [&_button]:pl-9 [&_button]:text-app [&_button]:font-normal [&_button]:text-secondary-token [&_button_svg]:absolute [&_button_svg]:left-3 [&_button_span]:not-sr-only'>
          {leading}
          {mobileActions}
          {children}
        </div>
      </SheetContent>
    </Sheet>
  ) : (
    <>
      {leading}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          {options}
          {active && (
            <DropdownMenuItem onSelect={clear}>{clearText}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {children}
    </>
  );
}
