'use client';

import * as React from 'react';
import { MUTED_UNTIL_HOVER_CLASS } from '../lib/muted-until-hover';
import { cn } from '../lib/utils';
import { badgeVariants } from './badge';
import { Button } from './button';
import { MenuScrollBody } from './common-dropdown-scroll-body';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export type StackableBadgeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'accent'
  | 'warning'
  | 'error';

/** One stable entry in a compact stack. Input order is display order. */
export interface StackableBadgeItem {
  /** Stable identity. Labels and icons may repeat. */
  readonly id: string;
  /** Shown beside the active entry and in the full-list disclosure. */
  readonly label: string;
  /** Tiny brand or semantic mark. Without one the entry shows a dot. */
  readonly icon?: React.ReactNode;
  readonly tone?: StackableBadgeTone;
  /** Trailing note in the full list, such as a status. Never in the stack. */
  readonly description?: string;
  readonly selected?: boolean;
  readonly disabled?: boolean;
}

export interface StackableBadgeGroupProps
  extends Omit<React.FieldsetHTMLAttributes<HTMLFieldSetElement>, 'children'> {
  readonly items: readonly StackableBadgeItem[];
  /** Entries drawn in the stack, overflow aside. A minimum of one remains. */
  readonly maxVisible?: number;
  /** Compact table geometry is the default; standard uses the same fixed slot. */
  readonly density?: 'dense' | 'standard';
  /**
   * Fixed inline slot selected by the consumer. Compact is table-first; every
   * item count uses the same slot so adjacent columns never move. `auto` hugs
   * the content for inline metadata outside tables.
   */
  readonly width?: 'compact' | 'standard' | 'auto';
  /**
   * Rest every colored mark at the shared muted-until-hover desaturation.
   * On by default: color returns while the group is hovered or focused.
   */
  readonly muted?: boolean;
  /** Override the list announcement when the item labels alone are insufficient. */
  readonly ariaLabel?: string;
}

const HOVER_OPEN_DELAY_MS = 300;
const HOVER_CLOSE_DELAY_MS = 200;

const visibleCap = (maxVisible: number) => Math.max(1, maxVisible);

const entryClasses = (item: StackableBadgeItem) =>
  cn(
    badgeVariants({ size: 'sm', tone: item.tone ?? 'neutral' }),
    'relative h-5 shrink-0 justify-start gap-0 whitespace-nowrap border-2 border-surface-0 px-0.5 text-start',
    'transition-muted-mark duration-fast ease-interactive motion-reduce:transition-none',
    'group-hover/badge-stack:bg-surface-2 group-focus-within/badge-stack:bg-surface-2',
    item.selected && 'ring-1 ring-accent/40',
    item.disabled && 'text-tertiary-token'
  );

/**
 * The decorative brand mark is the only muted part of an entry. Muting the
 * entry itself composites the visible label under `opacity-70`, which measured
 * 4.02:1 at 10px on the dark canvas in the Storybook axe lane (JOV-15001).
 */
function BadgeMark({
  item,
  muted,
}: {
  readonly item: StackableBadgeItem;
  readonly muted: boolean;
}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'grid size-3.5 shrink-0 place-items-center',
        muted && MUTED_UNTIL_HOVER_CLASS
      )}
    >
      {item.icon ?? <span className='size-1.5 rounded-full bg-current' />}
    </span>
  );
}

interface StackEntryProps {
  readonly item: StackableBadgeItem;
  readonly index: number;
  readonly expanded: boolean;
  readonly muted: boolean;
  readonly density: 'dense' | 'standard';
  readonly onActivate: (id: string) => void;
}

/**
 * One overlapped entry. Its name slides out of a collapsed max-width track,
 * so only the active entry carries a label and the slot width never grows.
 */
function StackEntry({
  item,
  index,
  expanded,
  muted,
  density,
  onActivate,
}: StackEntryProps) {
  return (
    <span
      className={cn(
        entryClasses(item),
        index > 0 && '-ms-1.5',
        expanded ? 'z-10 min-w-0 shrink' : 'shrink-0',
        density === 'standard' && 'h-6 px-1'
      )}
      style={{ zIndex: expanded ? undefined : index }}
      data-expanded={expanded || undefined}
      data-selected={item.selected || undefined}
      data-disabled={item.disabled || undefined}
      data-stack-entry={item.id}
      onPointerEnter={() => onActivate(item.id)}
    >
      <BadgeMark item={item} muted={muted} />
      <span
        className={cn(
          'min-w-0 truncate transition-inline-reveal duration-fast ease-interactive motion-reduce:transition-none',
          expanded ? 'max-w-24 ps-1 pe-0.5 opacity-100' : 'max-w-0 opacity-0'
        )}
      >
        {item.label}
      </span>
    </span>
  );
}

function useHoverDisclosure() {
  const [open, setOpen] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedByHover = React.useRef(false);

  const clear = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const schedule = React.useCallback(
    (next: boolean, delay: number) => {
      clear();
      timer.current = setTimeout(() => {
        openedByHover.current = next;
        setOpen(next);
      }, delay);
    },
    [clear]
  );

  React.useEffect(() => clear, [clear]);

  const isMouse = (event: React.PointerEvent) => event.pointerType === 'mouse';

  return {
    open,
    openedByHover,
    onOpenChange: (next: boolean) => {
      clear();
      openedByHover.current = false;
      setOpen(next);
    },
    triggerHandlers: {
      onPointerEnter: (event: React.PointerEvent) => {
        if (isMouse(event)) schedule(true, HOVER_OPEN_DELAY_MS);
      },
      onPointerLeave: (event: React.PointerEvent) => {
        if (isMouse(event) && openedByHover.current) {
          schedule(false, HOVER_CLOSE_DELAY_MS);
        } else if (isMouse(event) && !open) {
          clear();
        }
      },
      onClick: (event: React.MouseEvent) => {
        // A click on a hover-opened list pins it instead of closing it.
        event.preventDefault();
        clear();
        const pinned = openedByHover.current;
        openedByHover.current = false;
        setOpen(current => (pinned ? true : !current));
      },
    },
    contentHandlers: {
      onPointerEnter: clear,
      onPointerLeave: (event: React.PointerEvent) => {
        if (isMouse(event) && openedByHover.current) {
          schedule(false, HOVER_CLOSE_DELAY_MS);
        }
      },
    },
  };
}

interface OverflowDisclosureProps {
  readonly items: readonly StackableBadgeItem[];
  readonly overflowCount: number;
  readonly density: 'dense' | 'standard';
}

function OverflowDisclosure({
  items,
  overflowCount,
  density,
}: OverflowDisclosureProps) {
  const disclosure = useHoverDisclosure();
  const listRef = React.useRef<HTMLUListElement>(null);

  return (
    <Popover open={disclosure.open} onOpenChange={disclosure.onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          aria-label={`Show ${overflowCount} more`}
          className={cn(
            'ms-1 h-5 min-h-0 shrink-0 px-1.5 text-3xs font-medium tabular-nums text-tertiary-token',
            density === 'standard' && 'h-6'
          )}
          size='sm'
          variant='ghost'
          {...disclosure.triggerHandlers}
        >
          +{overflowCount}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='start'
        aria-label='All items'
        className='flex w-56 flex-col p-0'
        side='bottom'
        onOpenAutoFocus={event => {
          // Hover peeks keep focus put; a press moves focus into the list so
          // PageDown, End and arrow keys scroll it natively.
          event.preventDefault();
          if (!disclosure.openedByHover.current) listRef.current?.focus();
        }}
        {...disclosure.contentHandlers}
      >
        {/* The popover caps itself at the space the viewport leaves; this
            caps the list at 16rem inside that, so long lists scroll. */}
        <div className='flex max-h-64 min-h-0 flex-col'>
          <MenuScrollBody>
            <ul
              ref={listRef}
              aria-label='All items'
              className='grid gap-0.5'
              tabIndex={-1}
            >
              {items.map(item => (
                <li
                  key={item.id}
                  aria-current={item.selected ? 'true' : undefined}
                  aria-disabled={item.disabled || undefined}
                  className={cn(
                    'flex min-h-8 items-center gap-2 rounded-lg px-2 text-xs text-secondary-token',
                    item.selected && 'bg-surface-1 text-primary-token',
                    item.disabled && 'text-tertiary-token'
                  )}
                >
                  <BadgeMark item={item} muted={false} />
                  <span className='min-w-0 truncate'>{item.label}</span>
                  {item.description && (
                    <span className='ms-auto shrink-0 text-tertiary-token'>
                      {item.description}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </MenuScrollBody>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Canonical compact badge stack for table cells and metadata rows.
 *
 * Entries overlap as tiny marks at the logical inline-start edge; the last
 * visible entry carries its name. Hovering any mark slides its name out and
 * tucks the previous one away, so exactly one label shows and the fixed slot
 * never moves adjacent columns. Every colored mark rests muted and returns to
 * full color while the group is hovered or focused. Overflow is a `+N`
 * disclosure that opens on hover (mouse) or press (touch, keyboard) and lists
 * every entry in input order inside a scroll body with edge fades.
 */
export function StackableBadgeGroup({
  items,
  maxVisible = 3,
  density = 'dense',
  width = 'compact',
  muted = true,
  ariaLabel,
  className,
  onPointerLeave,
  ...props
}: StackableBadgeGroupProps) {
  const [activeId, setActiveId] = React.useState<string | null>(null);

  if (items.length === 0) return null;

  const visible = items.slice(0, visibleCap(maxVisible));
  const overflowCount = Math.max(0, items.length - visible.length);
  const restingId = visible[visible.length - 1].id;
  const expandedId =
    activeId && visible.some(item => item.id === activeId)
      ? activeId
      : restingId;
  const itemLabel = items
    .map(item => item.label.trim())
    .filter(Boolean)
    .join(', ');
  const groupLabel = ariaLabel?.trim() || itemLabel || 'Badges';

  return (
    <fieldset
      aria-label={groupLabel}
      className={cn(
        'group/badge-stack group/muted m-0 inline-flex h-5 max-w-full min-w-0 items-center overflow-visible border-0 p-0',
        width === 'compact' && 'w-32',
        width === 'standard' && 'w-40',
        density === 'standard' && 'h-6',
        className
      )}
      data-slot='stackable-badge-group'
      data-density={density}
      data-width={width}
      data-muted={muted || undefined}
      onPointerLeave={event => {
        setActiveId(null);
        onPointerLeave?.(event);
      }}
      {...props}
    >
      <span aria-hidden='true' className='flex min-w-0 items-center'>
        {visible.map((item, index) => (
          <StackEntry
            key={item.id}
            item={item}
            index={index}
            expanded={item.id === expandedId}
            muted={muted}
            density={density}
            onActivate={setActiveId}
          />
        ))}
      </span>

      {overflowCount > 0 && (
        <OverflowDisclosure
          items={items}
          overflowCount={overflowCount}
          density={density}
        />
      )}
    </fieldset>
  );
}
