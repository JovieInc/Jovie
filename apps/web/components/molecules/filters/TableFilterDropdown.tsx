'use client';

import {
  Button,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  TooltipShortcut,
} from '@jovie/ui';
import {
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Icon } from '@/components/atoms/Icon';
import { DropdownEmptyRow } from '@/components/molecules/DropdownEmptyRow';
import {
  TOOLBAR_MENU_CONTENT_CLASS,
  TOOLBAR_MENU_HEADER_BADGE_CLASS,
  TOOLBAR_MENU_HEADER_CLASS,
  TOOLBAR_MENU_ITEM_CLASS,
  ToolbarMenuRow,
} from '@/components/molecules/menus/ToolbarMenuPrimitives';
import {
  PAGE_TOOLBAR_ACTION_ACTIVE_CLASS,
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS,
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_ICON_STROKE_WIDTH,
} from '@/components/molecules/page-toolbar-classes';
import { cn } from '@/lib/utils';
import { FilterCheckboxItem } from './FilterCheckboxItem';
import { FilterSearchInput } from './FilterSearchInput';

export interface TableFilterDropdownOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly leadingVisual?: ReactNode;
  readonly iconName?: string;
  readonly iconClassName?: string;
  readonly count?: number;
}

export interface TableFilterDropdownCategory<T extends string = string> {
  readonly id: string;
  readonly label: string;
  readonly iconName: string;
  readonly options: readonly TableFilterDropdownOption<T>[];
  readonly selectedIds: readonly T[];
  readonly onToggle: (id: T) => void;
  readonly searchPlaceholder?: string;
}

export interface TableFilterDropdownProps<T extends string = string> {
  readonly categories: readonly TableFilterDropdownCategory<T>[];
  readonly buttonClassName?: string;
  readonly iconOnly?: boolean;
  readonly emptyMessage?: string;
  readonly onClearAll?: () => void;
  readonly align?: 'start' | 'end';
  readonly headerLabel?: string;
  readonly shortcutHint?: string;
  /** Defaults to the modal treatment used in Tasks and Audience. */
  readonly modal?: boolean;
}

function TableFilterSection<T extends string>({
  category,
  search,
  searchRef,
  setSearch,
}: Readonly<{
  category: TableFilterDropdownCategory<T>;
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  setSearch: (value: string) => void;
}>) {
  const filteredOptions = useMemo(() => {
    if (!search.trim()) return category.options;
    const query = search.toLowerCase();
    return category.options.filter(option =>
      option.label.toLowerCase().includes(query)
    );
  }, [category.options, search]);

  return (
    <div className='flex max-h-80 min-h-0 min-w-0 flex-col'>
      <div className='px-2.5 pb-2 pt-0.5'>
        <FilterSearchInput
          value={search}
          onChange={setSearch}
          onClear={() => {
            setSearch('');
            searchRef.current?.focus();
          }}
          placeholder={category.searchPlaceholder ?? `Search ${category.label}`}
          inputRef={searchRef}
        />
      </div>
      <fieldset className='min-w-0 flex-1 overflow-y-auto px-1 pb-1'>
        <legend className='sr-only'>{category.label}</legend>
        {filteredOptions.length === 0 ? (
          <DropdownEmptyRow message='No options found' />
        ) : (
          filteredOptions.map(option => (
            <FilterCheckboxItem
              key={option.id}
              label={option.label}
              icon={
                option.leadingVisual ??
                (option.iconName ? (
                  <Icon
                    name={option.iconName}
                    className={cn(
                      'h-3.5 w-3.5 text-tertiary-token',
                      option.iconClassName
                    )}
                  />
                ) : undefined)
              }
              count={option.count}
              withinMenu={false}
              checked={category.selectedIds.includes(option.id)}
              onCheckedChange={() => category.onToggle(option.id)}
              searchInputRef={searchRef}
            />
          ))
        )}
      </fieldset>
    </div>
  );
}

function TableFilterCategoryButton<T extends string>({
  category,
  buttonRef,
  onOpen,
}: Readonly<{
  category: TableFilterDropdownCategory<T>;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
}>) {
  return (
    <Button
      ref={buttonRef}
      variant='ghost'
      size='sm'
      className={cn(TOOLBAR_MENU_ITEM_CLASS, 'w-full')}
      onClick={onOpen}
    >
      <ToolbarMenuRow
        leadingVisual={
          <Icon
            name={category.iconName}
            className='h-3.5 w-3.5 text-secondary-token'
          />
        }
        label={category.label}
        trailingVisual={
          <span className='flex items-center gap-1'>
            {category.selectedIds.length > 0 ? (
              <span className='inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-[color-mix(in_oklab,var(--app-shell-frame-seam)_44%,transparent)] bg-[color-mix(in_oklab,var(--linear-bg-surface-1)_30%,transparent)] px-1 text-3xs tabular-nums text-tertiary-token'>
                {category.selectedIds.length}
              </span>
            ) : null}
            <Icon name='ChevronRight' className='h-3.5 w-3.5 rtl:rotate-180' />
          </span>
        }
      />
    </Button>
  );
}

export function TableFilterDropdown<T extends string = string>({
  categories,
  buttonClassName,
  iconOnly = true,
  emptyMessage = 'No filters found',
  onClearAll,
  align = 'end',
  headerLabel,
  shortcutHint,
  modal = true,
}: Readonly<TableFilterDropdownProps<T>>) {
  const [isOpen, setIsOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [returnCategoryId, setReturnCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const categoryButtonRef = useRef<HTMLButtonElement>(null);
  const category = categories.find(item => item.id === categoryId);
  const activeCategoryId = category?.id;
  const dialogLabel = headerLabel ?? 'Filter';
  const hasAnyFilter = categories.some(category => category.selectedIds.length);

  function handleOpenChange(open: boolean) {
    setIsOpen(open);
    if (!open) {
      setCategoryId(null);
      setReturnCategoryId(null);
      setSearch('');
    }
  }

  useLayoutEffect(() => {
    if (activeCategoryId) searchRef.current?.focus();
    else if (returnCategoryId) categoryButtonRef.current?.focus();
  }, [activeCategoryId, returnCategoryId]);

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange} modal={modal}>
      <TooltipShortcut label='Filter' side='bottom'>
        <PopoverTrigger asChild>
          <Button
            variant='ghost'
            size='sm'
            className={cn(
              PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
              iconOnly && PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS,
              (isOpen || hasAnyFilter) && PAGE_TOOLBAR_ACTION_ACTIVE_CLASS,
              buttonClassName
            )}
            aria-pressed={isOpen || hasAnyFilter}
          >
            <Icon
              name='Filter'
              className={PAGE_TOOLBAR_ICON_CLASS}
              strokeWidth={PAGE_TOOLBAR_ICON_STROKE_WIDTH}
            />
            <span
              className={cn(iconOnly ? 'sr-only' : 'sr-only md:not-sr-only')}
            >
              Filter
            </span>
          </Button>
        </PopoverTrigger>
      </TooltipShortcut>

      <PopoverContent
        align={align}
        size='bare'
        sideOffset={4}
        aria-label={dialogLabel}
        aria-modal={modal || undefined}
        data-filter-options-scope=''
        data-menu-surface='toolbar'
        onEscapeKeyDown={event => {
          if (event.target === searchRef.current && search) {
            event.preventDefault();
            setSearch('');
          }
        }}
        className={cn(TOOLBAR_MENU_CONTENT_CLASS, 'flex w-64 flex-col p-0')}
      >
        <div
          data-menu-header
          className={cn(
            TOOLBAR_MENU_HEADER_CLASS,
            'flex items-center gap-2 px-2.5 py-1.5'
          )}
        >
          {category ? (
            <IconButton
              variant='inline'
              size='xs'
              ariaLabel='Back'
              onClick={() => {
                setReturnCategoryId(category.id);
                setCategoryId(null);
                setSearch('');
              }}
            >
              <Icon
                name='ChevronRight'
                className='h-3.5 w-3.5 rotate-180 rtl:rotate-0'
              />
            </IconButton>
          ) : null}
          <span className='min-w-0 flex-1 truncate text-2xs font-semibold text-secondary-token'>
            {category ? (headerLabel ?? category.label) : dialogLabel}
          </span>
          {shortcutHint ? (
            <span className={TOOLBAR_MENU_HEADER_BADGE_CLASS}>
              {shortcutHint}
            </span>
          ) : null}
        </div>
        {category ? (
          <TableFilterSection
            category={category}
            search={search}
            searchRef={searchRef}
            setSearch={setSearch}
          />
        ) : (
          <div className='min-h-0 overflow-y-auto px-1 pb-1'>
            {categories.length === 0 ? (
              <DropdownEmptyRow message={emptyMessage} />
            ) : (
              categories.map(item => (
                <TableFilterCategoryButton
                  key={item.id}
                  category={item}
                  buttonRef={
                    returnCategoryId === item.id ? categoryButtonRef : undefined
                  }
                  onOpen={() => {
                    setReturnCategoryId(null);
                    setCategoryId(item.id);
                  }}
                />
              ))
            )}
            {hasAnyFilter && onClearAll ? (
              <Button
                variant='ghost'
                size='sm'
                className={cn(TOOLBAR_MENU_ITEM_CLASS, 'w-full')}
                onClick={() => {
                  onClearAll();
                  handleOpenChange(false);
                }}
              >
                <ToolbarMenuRow
                  leadingVisual={
                    <Icon name='X' className='h-3.5 w-3.5' strokeWidth={2} />
                  }
                  label='Clear All Filters'
                />
              </Button>
            ) : null}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
