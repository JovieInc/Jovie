'use client';
import { CommonDropdown, type CommonDropdownItem } from '@jovie/ui';
import { Grid3x3, LayoutList, SlidersHorizontal, Table2 } from 'lucide-react';
import {
  PAGE_TOOLBAR_ICON_CLASS,
  PageToolbarActionButton,
  ViewModeSlider,
  type ViewModeSliderOption,
} from '@/components/organisms/table';
import type { LibraryViewMode } from './library-data';
import type { LibrarySortKey } from './library-sort-helpers';

export function DisplayDropdown({
  compactView,
  columns,
  sortLabels,
  className,
  sort,
  onSort,
}: {
  readonly sortLabels: Record<LibrarySortKey, string>;
  readonly className?: string;
  readonly columns?: {
    expanded: boolean;
    onChange: (expanded: boolean) => void;
  };
  readonly compactView?: {
    view: LibraryViewMode;
    onView: (view: LibraryViewMode) => void;
  };
  readonly sort: LibrarySortKey;
  readonly onSort: (sort: LibrarySortKey) => void;
}) {
  const label = 'Display';
  const items: CommonDropdownItem[] = (
    Object.keys(sortLabels) as LibrarySortKey[]
  ).map(key => ({
    id: key,
    type: 'action',
    label: sortLabels[key],
    selected: sort === key,
    onClick: () => onSort(key),
  }));
  if (columns) {
    items.push(
      { id: 'columns-divider', type: 'separator' },
      {
        id: 'columns',
        type: 'checkbox',
        label: 'More Columns',
        checked: columns.expanded,
        onCheckedChange: columns.onChange,
      }
    );
  }
  if (compactView) {
    items.push({ id: 'view', type: 'separator' });
    for (const option of LIBRARY_VIEW_MODE_OPTIONS) {
      items.push({
        id: option.value,
        type: 'action',
        label: option.label,
        icon: option.icon,
        selected: compactView.view === option.value,
        onClick: () => compactView.onView(option.value),
      });
    }
  }
  return (
    <CommonDropdown
      size='compact'
      items={items}
      trigger={
        <PageToolbarActionButton
          label={label}
          icon={
            <SlidersHorizontal
              className={PAGE_TOOLBAR_ICON_CLASS}
              strokeWidth={2.25}
            />
          }
          ariaLabel={label}
          title={label}
          iconOnly
          className={className}
        />
      }
    />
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
