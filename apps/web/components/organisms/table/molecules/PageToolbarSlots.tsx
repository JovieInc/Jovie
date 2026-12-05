'use client';

// @coverage-via apps/web/components/organisms/table/molecules/PageToolbarSlots.test.tsx
import { Button, CommonDropdown, type CommonDropdownItem } from '@jovie/ui';
import { Plus } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import { type ReactNode, useEffect, useRef } from 'react';
import { AppSearchField } from '@/components/molecules/AppSearchField';
import {
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_ICON_STROKE_WIDTH,
} from '@/components/molecules/page-toolbar-classes';
import { useDebouncedInput } from '@/lib/pacer/hooks';
import { cn } from '@/lib/utils';
import {
  PageToolbarFilterChip,
  PageToolbarPrimaryAction,
} from './PageToolbarParts';

/**
 * Slot parts that sit inside PageToolbar's canonical anatomy (see
 * PageToolbarParts): an inline search at the end of the bar, the applied
 * filter chips as one wrapping group, and an Add menu as the one primary.
 */

interface PageToolbarSearchProps {
  /** Placeholder and accessible name, e.g. "Search library". */
  readonly label: string;
  /** URL search param the query lives in. */
  readonly param?: string;
  /** Called with the debounced query after the URL updates. */
  readonly onQueryChange?: (query: string) => void;
  readonly debounceMs?: number;
  readonly className?: string;
}

/**
 * Inline search for the end of a toolbar. The query lives in the URL
 * (`?q=` by default) and updates with history.replaceState, so typing never
 * adds history entries or triggers a server navigation, and a reload or a
 * shared link restores the same results.
 */
export function PageToolbarSearch({
  label,
  param = 'q',
  onQueryChange,
  debounceMs = 250,
  className,
}: PageToolbarSearchProps) {
  const [query, setQuery] = useQueryState(
    param,
    parseAsString
      .withDefault('')
      .withOptions({ history: 'replace', shallow: true, clearOnDefault: true })
  );
  // The last query this field wrote, so its own URL echo never overwrites
  // what is being typed.
  const written = useRef(query);
  const write = (next: string) => {
    const trimmed = next.trim();
    const nextQuery = trimmed ? next : '';
    // Pacer also executes for the initial value and external URL echoes.
    // A redundant history write can restore this route while a sidebar
    // navigation is pending, cancelling the destination's RSC request.
    if (next === written.current || nextQuery === written.current) return;
    written.current = nextQuery;
    void setQuery(trimmed ? next : null);
    onQueryChange?.(trimmed);
  };
  const { value, setValue, clear } = useDebouncedInput({
    initialValue: query,
    delay: debounceMs,
    onDebouncedChange: write,
  });

  // Back/forward or another writer changed the param: show it.
  useEffect(() => {
    if (query === written.current) return;
    written.current = query;
    setValue(query);
  }, [query, setValue]);

  const reset = () => {
    clear();
    write('');
  };

  return (
    <AppSearchField
      value={value}
      onChange={setValue}
      onClear={reset}
      onEscape={reset}
      placeholder={label}
      ariaLabel={label}
      className={cn('w-48 min-w-0 shrink', className)}
    />
  );
}

export interface PageToolbarAppliedFilter {
  readonly id: string;
  /** The field, e.g. "Type". */
  readonly field: string;
  /** The applied value, e.g. "Releases". */
  readonly value: ReactNode;
}

interface PageToolbarFilterChipsProps {
  readonly filters: readonly PageToolbarAppliedFilter[];
  readonly onRemove: (id: string) => void;
  /** Shown once two or more filters are applied. */
  readonly onClearAll?: () => void;
  readonly className?: string;
}

/**
 * The applied filters as one group of chips ("Type · Releases"). The group
 * wraps onto a second line rather than scrolling or truncating a chip, and
 * renders nothing when no filter is applied, so the toolbar drops its divider.
 */
export function PageToolbarFilterChips({
  filters,
  onRemove,
  onClearAll,
  className,
}: PageToolbarFilterChipsProps) {
  if (filters.length === 0) return null;
  return (
    <ul
      aria-label='Applied Filters'
      data-page-toolbar-filter-chips=''
      className={cn('flex min-w-0 flex-wrap items-center gap-1', className)}
    >
      {filters.map(filter => (
        <li key={filter.id} className='contents'>
          <PageToolbarFilterChip
            field={filter.field}
            value={filter.value}
            onRemove={() => onRemove(filter.id)}
          />
        </li>
      ))}
      {onClearAll && filters.length > 1 ? (
        <li className='contents'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={onClearAll}
            className={cn(
              PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
              'shrink-0 whitespace-nowrap'
            )}
          >
            Clear All
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

export interface PageToolbarAddOption {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

interface PageToolbarAddMenuProps {
  readonly options: readonly PageToolbarAddOption[];
  readonly label?: string;
  readonly className?: string;
}

/**
 * The toolbar's one primary action when it adds more than one kind of thing
 * (a release, a video from YouTube, a ledger import). Pass it as the
 * toolbar's primaryAction; it counts as the primary for the one-primary rule.
 */
export function PageToolbarAddMenu({
  options,
  label = 'Add',
  className,
}: PageToolbarAddMenuProps) {
  const items: CommonDropdownItem[] = options.map(option => ({
    id: option.id,
    type: 'action',
    label: option.label,
    icon: option.icon,
    description: option.description,
    disabled: option.disabled,
    onClick: option.onSelect,
  }));
  return (
    <CommonDropdown
      variant='dropdown'
      size='compact'
      align='end'
      items={items}
      trigger={
        <PageToolbarPrimaryAction
          label={label}
          aria-haspopup='menu'
          className={className}
          icon={
            <Plus
              className={PAGE_TOOLBAR_ICON_CLASS}
              strokeWidth={PAGE_TOOLBAR_ICON_STROKE_WIDTH}
              aria-hidden='true'
            />
          }
        />
      }
    />
  );
}
