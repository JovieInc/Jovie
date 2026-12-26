'use client';

// PageToolbarSelect and the shell experiments share this compound API.
// The UI atoms own portals, menu geometry, focus, selection and indicators.
import {
  CompositeField,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  HostDrawnInput,
  MENU_SEARCH_FIELD_BASE,
  MENU_SEARCH_HEADER_BASE,
  MENU_SEARCH_PREFIX_BASE,
  MENU_SHORTCUT_BASE,
  PlainButton,
} from '@jovie/ui';
import { Link2, Search, X } from 'lucide-react';
import {
  createContext,
  type ElementRef,
  forwardRef,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EntityPopover,
  type EntityPopoverData,
  EntityRowArt,
  formatEntitySubtitle,
} from './EntityPopover';

// ---------------------------------------------------------------------------
// Filter context — items register their label so they can hide on no-match.
// ---------------------------------------------------------------------------

interface FilterContextValue {
  readonly query: string;
  readonly enabled: boolean;
  readonly registerMatch: (id: string, matches: boolean) => void;
  readonly visibleCount: number;
}

const FilterContext = createContext<FilterContextValue>({
  query: '',
  enabled: false,
  registerMatch: () => {},
  visibleCount: 0,
});

function useFilterMatch(label: string, secondaryText?: string): boolean {
  const { query, enabled, registerMatch } = useContext(FilterContext);
  const id = useId();
  const matches = useMemo(() => {
    if (!enabled || !query) return true;
    const haystack = `${label} ${secondaryText ?? ''}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  }, [enabled, query, label, secondaryText]);
  useEffect(() => {
    registerMatch(id, matches);
    return () => registerMatch(id, true);
  }, [id, matches, registerMatch]);
  return matches;
}

// ---------------------------------------------------------------------------
// Entity hover context — coordinates popover open/close + pointer bridge.
// ---------------------------------------------------------------------------

interface EntityHoverContextValue {
  readonly active: { entity: EntityPopoverData; anchor: HTMLElement } | null;
  readonly requestOpen: (
    entity: EntityPopoverData,
    anchor: HTMLElement
  ) => void;
  readonly requestClose: () => void;
  readonly cancelClose: () => void;
  readonly onEntityActivate?: (entity: EntityPopoverData) => void;
}

const EntityHoverContext = createContext<EntityHoverContextValue>({
  active: null,
  requestOpen: () => {},
  requestClose: () => {},
  cancelClose: () => {},
});

const ENTITY_OPEN_DELAY_MS = 200;
const ENTITY_CLOSE_DELAY_MS = 120;

// ---------------------------------------------------------------------------
// Shell menu options

interface ShellDropdownProps {
  readonly trigger: ReactNode;
  readonly children: ReactNode;
  readonly align?: 'start' | 'center' | 'end';
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly sideOffset?: number;
  readonly alignOffset?: number;
  readonly searchable?: boolean;
  readonly searchPlaceholder?: string;
  readonly emptyMessage?: string;
  readonly width?: number | 'trigger';
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly defaultOpen?: boolean;
  readonly modal?: boolean;
  readonly onEntityActivate?: (entity: EntityPopoverData) => void;
  readonly contentClassName?: string;
}

function ShellDropdownRoot({
  trigger,
  children,
  align = 'start',
  side = 'bottom',
  sideOffset = 6,
  alignOffset = 0,
  searchable = false,
  searchPlaceholder = 'Filter…',
  emptyMessage = 'No matches',
  width = 224,
  open,
  onOpenChange,
  defaultOpen,
  modal,
  onEntityActivate,
  contentClassName,
}: ShellDropdownProps) {
  const [query, setQuery] = useState('');
  const matchesRef = useRef<Map<string, boolean>>(new Map());
  const [visibleCount, setVisibleCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Recompute visible count by reading the live map. Ref-based registration
  // means we don't trigger a re-render per item; we batch with rAF.
  const scheduleCountUpdate = useCallback(() => {
    requestAnimationFrame(() => {
      let n = 0;
      matchesRef.current.forEach(v => {
        if (v) n += 1;
      });
      setVisibleCount(n);
    });
  }, []);

  const registerMatch = useCallback(
    (id: string, matches: boolean) => {
      matchesRef.current.set(id, matches);
      scheduleCountUpdate();
    },
    [scheduleCountUpdate]
  );

  // Reset filter on close.
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) setQuery('');
      onOpenChange?.(next);
    },
    [onOpenChange]
  );

  const filterCtx = useMemo<FilterContextValue>(
    () => ({
      query,
      enabled: searchable,
      registerMatch,
      visibleCount,
    }),
    [query, searchable, registerMatch, visibleCount]
  );

  // Entity hover state.
  const [active, setActive] = useState<EntityHoverContextValue['active']>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== undefined) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
    }
  }, []);

  const requestOpen = useCallback(
    (entity: EntityPopoverData, anchor: HTMLElement) => {
      cancelClose();
      if (
        active?.entity.id === entity.id &&
        active?.entity.kind === entity.kind
      ) {
        return;
      }
      if (openTimer.current !== undefined)
        window.clearTimeout(openTimer.current);
      openTimer.current = window.setTimeout(() => {
        setActive({ entity, anchor });
        openTimer.current = undefined;
      }, ENTITY_OPEN_DELAY_MS);
    },
    [active, cancelClose]
  );

  const requestClose = useCallback(() => {
    if (openTimer.current !== undefined) {
      window.clearTimeout(openTimer.current);
      openTimer.current = undefined;
    }
    if (closeTimer.current !== undefined)
      window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setActive(null);
      closeTimer.current = undefined;
    }, ENTITY_CLOSE_DELAY_MS);
  }, []);

  // Cleanup on unmount.
  useEffect(
    () => () => {
      if (openTimer.current !== undefined)
        window.clearTimeout(openTimer.current);
      if (closeTimer.current !== undefined)
        window.clearTimeout(closeTimer.current);
    },
    []
  );

  const entityCtx = useMemo<EntityHoverContextValue>(
    () => ({
      active,
      requestOpen,
      requestClose,
      cancelClose,
      onEntityActivate,
    }),
    [active, requestOpen, requestClose, cancelClose, onEntityActivate]
  );

  const isEmpty = searchable && query.trim().length > 0 && visibleCount === 0;
  const widthStyle = {
    width:
      width === 'trigger' ? 'var(--radix-dropdown-menu-trigger-width)' : width,
    maxWidth: 'calc(100vw - 1rem)',
  };
  return (
    <DropdownMenu
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={handleOpenChange}
      modal={modal}
    >
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>

      <DropdownMenuContent
        role={searchable ? 'dialog' : 'menu'}
        aria-orientation={searchable ? undefined : 'vertical'}
        aria-label={searchable ? 'Filter Menu' : undefined}
        align={align}
        side={side}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={8}
        loop
        style={widthStyle}
        className={contentClassName}
        onCloseAutoFocus={() => {
          // When the menu closes, also close the entity popover.
          setActive(null);
        }}
      >
        <FilterContext.Provider value={filterCtx}>
          <EntityHoverContext.Provider value={entityCtx}>
            {searchable ? (
              <FilterInput
                inputRef={inputRef}
                value={query}
                onChange={setQuery}
                placeholder={searchPlaceholder}
              />
            ) : null}
            <div
              role={searchable && !isEmpty ? 'menu' : undefined}
              className='max-h-80 overflow-y-auto overflow-x-hidden'
            >
              {children}
              {isEmpty ? (
                <output className='block px-3 py-5 text-center text-xs text-tertiary-token'>
                  {emptyMessage}
                </output>
              ) : null}
            </div>
          </EntityHoverContext.Provider>
        </FilterContext.Provider>
      </DropdownMenuContent>

      <EntityHoverPortal value={entityCtx} />
    </DropdownMenu>
  );
}
// ---------------------------------------------------------------------------
// Filter input — sticky at top, ESC clears, hairline below.
// ---------------------------------------------------------------------------

interface FilterInputProps {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly placeholder: string;
}

function FilterInput({
  inputRef,
  value,
  onChange,
  placeholder,
}: FilterInputProps) {
  return (
    <div className={MENU_SEARCH_HEADER_BASE}>
      <CompositeField
        shape='md'
        size='sm'
        surface='shell'
        className={MENU_SEARCH_FIELD_BASE}
      >
        <Search className={MENU_SEARCH_PREFIX_BASE} strokeWidth={2.25} />
        <HostDrawnInput
          ref={inputRef}
          value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            // Don't let space/letters bubble up to Radix's typeahead — Radix
            // would jump focus to a matching item and steal the keystroke.
            e.stopPropagation();
            if (e.key === 'Escape') {
              if (value) {
                onChange('');
                e.preventDefault();
              }
            }
          }}
          placeholder={placeholder}
          aria-label='Filter Dropdown Items'
        />
        {value ? (
          <PlainButton
            type='button'
            onClick={() => onChange('')}
            aria-label='Clear Filter'
            className='flex size-6 items-center justify-center text-tertiary-token hover:text-primary-token'
          >
            <X className='h-3 w-3' strokeWidth={2.25} />
          </PlainButton>
        ) : null}
      </CompositeField>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header block — avatar / name / email pattern (UserMenu).
// ---------------------------------------------------------------------------

interface HeaderProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly avatar?: ReactNode;
  readonly onMouseEnter?: (e: MouseEvent<HTMLDivElement>) => void;
  readonly onMouseLeave?: (e: MouseEvent<HTMLDivElement>) => void;
  readonly entity?: EntityPopoverData;
}

function ShellDropdownHeader({ title, subtitle, avatar, entity }: HeaderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const ctx = useContext(EntityHoverContext);

  const onEnter = () => {
    if (entity && ref.current) ctx.requestOpen(entity, ref.current);
  };
  const onLeave = () => {
    if (entity) ctx.requestClose();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover is a supplementary preview affordance; the element remains a non-interactive header block (no click target).
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: same — pointer events feed the entity popover for sighted users; keyboard users get the same reveal via focus on actual menu items.
    <div
      ref={ref}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
      className='mb-1 flex items-start gap-2.5 border-b border-default p-2'
    >
      {avatar ? <span className='shrink-0'>{avatar}</span> : null}
      <div className='min-w-0 flex-1'>
        <div className='block text-xs text-primary-token truncate'>{title}</div>
        {subtitle ? (
          <div className='mt-0.5 block text-2xs text-tertiary-token truncate'>
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Menu item.
// ---------------------------------------------------------------------------

type LucideLikeIcon = React.ComponentType<{
  className?: string;
  strokeWidth?: number;
}>;

interface ItemBaseProps {
  readonly label: string;
  readonly icon?: LucideLikeIcon;
  readonly description?: string;
  readonly shortcut?: string;
  readonly tone?: 'default' | 'danger';
  readonly disabled?: boolean;
  readonly onSelect?: (e: Event) => void;
  readonly trailing?: ReactNode;
}

const ShellDropdownItem = forwardRef<
  ElementRef<typeof DropdownMenuItem>,
  ItemBaseProps
>(
  (
    {
      label,
      icon: Icon,
      description,
      shortcut,
      tone = 'default',
      disabled,
      onSelect,
      trailing,
    },
    ref
  ) => {
    const visible = useFilterMatch(label, description);
    if (!visible) return null;
    return (
      <DropdownMenuItem
        ref={ref}
        disabled={disabled}
        onSelect={onSelect}
        variant={tone === 'danger' ? 'destructive' : 'default'}
      >
        {Icon ? <Icon aria-hidden='true' strokeWidth={2.25} /> : null}
        <ItemBody label={label} description={description} />
        {trailing}
        {shortcut ? <ShortcutChip>{shortcut}</ShortcutChip> : null}
      </DropdownMenuItem>
    );
  }
);
ShellDropdownItem.displayName = 'ShellDropdown.Item';

function ItemBody({
  label,
  description,
}: {
  readonly label: string;
  readonly description?: string;
}) {
  if (!description) {
    return <span className='flex-1 min-w-0 truncate'>{label}</span>;
  }
  return (
    <span className='flex-1 min-w-0'>
      <span className='block truncate'>{label}</span>
      <span className='mt-0.5 block text-2xs text-tertiary-token'>
        {description}
      </span>
    </span>
  );
}

function ShortcutChip({ children }: { readonly children: ReactNode }) {
  return <kbd className={MENU_SHORTCUT_BASE}>{children}</kbd>;
}

// ---------------------------------------------------------------------------
// CheckboxItem
// ---------------------------------------------------------------------------

interface CheckboxItemProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onCheckedChange: (next: boolean) => void;
  readonly description?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

const ShellDropdownCheckboxItem = forwardRef<
  ElementRef<typeof DropdownMenuCheckboxItem>,
  CheckboxItemProps
>(
  (
    { label, checked, onCheckedChange, description, shortcut, disabled },
    ref
  ) => {
    const visible = useFilterMatch(label, description);
    if (!visible) return null;
    return (
      <DropdownMenuCheckboxItem
        ref={ref}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
      >
        <ItemBody label={label} description={description} />
        {shortcut ? <ShortcutChip>{shortcut}</ShortcutChip> : null}
      </DropdownMenuCheckboxItem>
    );
  }
);
ShellDropdownCheckboxItem.displayName = 'ShellDropdown.CheckboxItem';

// ---------------------------------------------------------------------------
// RadioGroup / RadioItem
// ---------------------------------------------------------------------------

interface RadioItemProps {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
  readonly icon?: LucideLikeIcon;
  readonly shortcut?: string;
  readonly disabled?: boolean;
}

const ShellDropdownRadioItem = forwardRef<
  ElementRef<typeof DropdownMenuRadioItem>,
  RadioItemProps
>(({ value, label, description, icon: Icon, shortcut, disabled }, ref) => {
  const visible = useFilterMatch(label, description);
  if (!visible) return null;
  // The table API sends the accessible label including the localized count.
  const count = description
    ? null
    : /^(.+) \(([0-9,]+|Unavailable)\)$/.exec(label);
  return (
    <DropdownMenuRadioItem
      ref={ref}
      aria-label={count ? label : undefined}
      textValue={label}
      value={value}
      disabled={disabled}
    >
      {Icon ? <Icon aria-hidden='true' strokeWidth={2.25} /> : null}
      <ItemBody label={count?.[1] ?? label} description={description} />
      {count && (
        <>
          {' '}
          <span className='text-tertiary-token tabular-nums'>({count[2]})</span>
        </>
      )}
      {shortcut ? <ShortcutChip>{shortcut}</ShortcutChip> : null}
    </DropdownMenuRadioItem>
  );
});
ShellDropdownRadioItem.displayName = 'ShellDropdown.RadioItem';

// ---------------------------------------------------------------------------
// Sub / SubTrigger / SubContent
// ---------------------------------------------------------------------------

interface SubTriggerProps {
  readonly label: string;
  readonly icon?: LucideLikeIcon;
  readonly description?: string;
}

const ShellDropdownSubTrigger = forwardRef<
  ElementRef<typeof DropdownMenuSubTrigger>,
  SubTriggerProps
>(({ label, icon: Icon, description }, ref) => {
  // Submenu triggers stay visible during filtering. The trigger label may
  // not match the query, but its descendants might — hiding the trigger
  // would cut off the only path to those matches. The submenu's own
  // FilterContext gates its inner items independently.
  return (
    <DropdownMenuSubTrigger ref={ref}>
      {Icon ? <Icon aria-hidden='true' strokeWidth={2.25} /> : null}
      <ItemBody label={label} description={description} />
    </DropdownMenuSubTrigger>
  );
});
ShellDropdownSubTrigger.displayName = 'ShellDropdown.SubTrigger';

interface SubContentProps {
  readonly children: ReactNode;
  readonly width?: number;
  readonly searchable?: boolean;
  readonly searchPlaceholder?: string;
  readonly emptyMessage?: string;
}

function ShellDropdownSubContent({
  children,
  width = 224,
  searchable = false,
  searchPlaceholder = 'Filter…',
  emptyMessage = 'No matches',
}: SubContentProps) {
  // Sub gets its own filter context so the parent's filter doesn't leak.
  const [query, setQuery] = useState('');
  const matchesRef = useRef<Map<string, boolean>>(new Map());
  const [visibleCount, setVisibleCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const scheduleCountUpdate = useCallback(() => {
    requestAnimationFrame(() => {
      let n = 0;
      matchesRef.current.forEach(v => {
        if (v) n += 1;
      });
      setVisibleCount(n);
    });
  }, []);

  const registerMatch = useCallback(
    (id: string, matches: boolean) => {
      matchesRef.current.set(id, matches);
      scheduleCountUpdate();
    },
    [scheduleCountUpdate]
  );

  const filterCtx = useMemo<FilterContextValue>(
    () => ({ query, enabled: searchable, registerMatch, visibleCount }),
    [query, searchable, registerMatch, visibleCount]
  );

  const isEmpty = searchable && query.trim().length > 0 && visibleCount === 0;
  const widthStyle = { width, maxWidth: 'calc(100vw - 1rem)' };

  return (
    <DropdownMenuSubContent
      sideOffset={6}
      collisionPadding={8}
      style={widthStyle}
    >
      <FilterContext.Provider value={filterCtx}>
        {searchable ? (
          <FilterInput
            inputRef={inputRef}
            value={query}
            onChange={setQuery}
            placeholder={searchPlaceholder}
          />
        ) : null}
        <div className='max-h-80 overflow-x-hidden overflow-y-auto'>
          {children}
          {isEmpty ? (
            <output className='block px-3 py-5 text-center text-xs text-tertiary-token'>
              {emptyMessage}
            </output>
          ) : null}
        </div>
      </FilterContext.Provider>
    </DropdownMenuSubContent>
  );
}

// ---------------------------------------------------------------------------
// EntityItem — row that represents an entity. Hovers a popover next to the row.
// ---------------------------------------------------------------------------

interface EntityItemProps {
  readonly entity: EntityPopoverData;
  readonly label?: string;
  readonly secondaryText?: string;
  readonly onSelect?: (e: Event) => void;
  readonly disabled?: boolean;
  readonly shortcut?: string;
  readonly selected?: boolean;
}

const ShellDropdownEntityItem = forwardRef<
  ElementRef<typeof DropdownMenuItem>,
  EntityItemProps
>(
  (
    { entity, label, secondaryText, onSelect, disabled, shortcut, selected },
    _ref
  ) => {
    const localRef = useRef<HTMLDivElement>(null);
    const ctx = useContext(EntityHoverContext);
    const resolvedLabel = label ?? entity.label;
    const resolvedSubtitle = secondaryText ?? formatEntitySubtitle(entity);
    const visible = useFilterMatch(
      resolvedLabel,
      resolvedSubtitle ?? undefined
    );
    if (!visible) return null;

    const onEnter = () => {
      if (localRef.current) ctx.requestOpen(entity, localRef.current);
    };
    const onLeave = () => ctx.requestClose();

    return (
      <DropdownMenuItem
        ref={localRef}
        disabled={disabled}
        onSelect={onSelect}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        onFocus={onEnter}
        onBlur={onLeave}
        data-selected={selected ? '' : undefined}
      >
        <EntityRowArt entity={entity} />
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-xs text-primary-token'>
            {resolvedLabel}
          </span>
          {resolvedSubtitle ? (
            <span className='mt-0.5 block text-2xs text-tertiary-token'>
              {resolvedSubtitle}
            </span>
          ) : null}
        </span>
        {shortcut ? (
          <ShortcutChip>{shortcut}</ShortcutChip>
        ) : (
          <Link2
            className='text-tertiary-token'
            strokeWidth={2.25}
            aria-hidden='true'
          />
        )}
      </DropdownMenuItem>
    );
  }
);
ShellDropdownEntityItem.displayName = 'ShellDropdown.EntityItem';

// ---------------------------------------------------------------------------
// Entity hover portal — owns the popover render + pointer-bridge handlers.
// ---------------------------------------------------------------------------

function EntityHoverPortal({
  value,
}: {
  readonly value: EntityHoverContextValue;
}) {
  if (!value.active) return null;
  return (
    <EntityPopover
      entity={value.active.entity}
      anchor={value.active.anchor}
      onPointerEnter={value.cancelClose}
      onPointerLeave={value.requestClose}
      onActivate={value.onEntityActivate}
    />
  );
}

// ---------------------------------------------------------------------------
// Compound export
// ---------------------------------------------------------------------------

export const ShellDropdown = Object.assign(ShellDropdownRoot, {
  Header: ShellDropdownHeader,
  Label: DropdownMenuLabel,
  Item: ShellDropdownItem,
  EntityItem: ShellDropdownEntityItem,
  CheckboxItem: ShellDropdownCheckboxItem,
  RadioGroup: DropdownMenuRadioGroup,
  RadioItem: ShellDropdownRadioItem,
  Sub: DropdownMenuSub,
  SubTrigger: ShellDropdownSubTrigger,
  SubContent: ShellDropdownSubContent,
  Separator: DropdownMenuSeparator,
});

export type { EntityPopoverData } from './EntityPopover';
