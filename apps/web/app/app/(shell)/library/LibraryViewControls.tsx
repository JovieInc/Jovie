'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@jovie/ui';
import { ArrowUpDown, Grid3x3, LayoutList, Table2 } from 'lucide-react';
import {
  TOOLBAR_MENU_CONTENT_CLASS,
  ToolbarMenuChoiceItem,
} from '@/components/molecules/menus/ToolbarMenuPrimitives';
import {
  PAGE_TOOLBAR_ICON_CLASS,
  PageToolbarActionButton,
  ViewModeSlider,
  type ViewModeSliderOption,
} from '@/components/organisms/table';
import type { LibraryViewMode } from './library-data';
import type { LibrarySortKey } from './library-sort-helpers';

const SORT_LABELS: Record<LibrarySortKey, string> = {
  releaseDate: 'Release Date',
  title: 'Title',
  status: 'Status',
  providers: 'Providers',
};

export function SortDropdown({
  compactView,
  className,
  sort,
  onSort,
}: {
  readonly className?: string;
  readonly compactView?: {
    view: LibraryViewMode;
    onView: (view: LibraryViewMode) => void;
  };
  readonly sort: LibrarySortKey;
  readonly onSort: (sort: LibrarySortKey) => void;
}) {
  const label = compactView ? 'Sort and View' : `Sort by ${SORT_LABELS[sort]}`;
  return (
    <Tooltip>
      <DropdownMenu>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <PageToolbarActionButton
              label={label}
              icon={
                <ArrowUpDown
                  className={PAGE_TOOLBAR_ICON_CLASS}
                  strokeWidth={2.25}
                />
              }
              ariaLabel={label}
              iconOnly
              className={className}
            />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <DropdownMenuContent
          align='end'
          side='bottom'
          sideOffset={6}
          aria-label={compactView ? label : 'Sort Work'}
          className={TOOLBAR_MENU_CONTENT_CLASS}
        >
          {(Object.keys(SORT_LABELS) as LibrarySortKey[]).map(key => (
            <ToolbarMenuChoiceItem
              key={key}
              active={sort === key}
              label={SORT_LABELS[key]}
              onSelect={() => onSort(key)}
            />
          ))}
          {compactView ? (
            <>
              <DropdownMenuSeparator />
              {LIBRARY_VIEW_MODE_OPTIONS.map(option => (
                <ToolbarMenuChoiceItem
                  key={option.value}
                  active={compactView.view === option.value}
                  label={option.label}
                  onSelect={() => compactView.onView(option.value)}
                />
              ))}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <TooltipContent side='bottom'>{label}</TooltipContent>
    </Tooltip>
  );
}

const LIBRARY_VIEW_MODE_OPTIONS: readonly ViewModeSliderOption<LibraryViewMode>[] =
  [
    { value: 'grid', label: 'Grid View', icon: Grid3x3 },
    { value: 'list', label: 'List View', icon: LayoutList },
    { value: 'table', label: 'Table View', icon: Table2 },
  ];

export function ViewToggle({
  view,
  onView,
}: {
  readonly view: LibraryViewMode;
  readonly onView: (view: LibraryViewMode) => void;
}) {
  return (
    <ViewModeSlider
      aria-label='Work View'
      data-testid='library-view-mode-slider'
      value={view}
      onChange={onView}
      options={LIBRARY_VIEW_MODE_OPTIONS}
    />
  );
}
