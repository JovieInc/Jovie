'use client';

import { CompositeField, HostDrawnInput, PlainButton } from '@jovie/ui';
import { Pencil } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/utils';

export type InlineEditRowValueTone = 'default' | 'mono' | 'tabular';

export interface InlineEditRowProps {
  /** Label rendered on the left of the row in caption tone. */
  readonly label: string;
  /** Current value rendered as `<dd>`. */
  readonly value: string;
  /**
   * Visual variant for the value. `'mono'` renders in monospace + tracking
   * (e.g. musical key, ISRC). `'tabular'` renders with `tabular-nums` so
   * numbers align across rows (e.g. BPM, length, ID).
   */
  readonly valueTone?: InlineEditRowValueTone;
  /**
   * Called with the committed value when the user hits Enter or blurs an
   * edit. Omit for read-only rows — the row drops its hover affordance and
   * the edit pencil is hidden.
   */
  readonly onCommit?: (next: string) => void;
  readonly className?: string;
  readonly sourceLabel?: string;
  readonly hideLabel?: boolean;
}

// 28px control row: the same canonical height the shell's header search field
// uses (h-7/min-h-7). The value cell stretches to this height so the row's one
// control clears the 24px WCAG target on both axes at every density.
const ROW_CLASS =
  'flex h-7 min-h-7 items-center gap-3 px-2 rounded-lg transition-colors duration-subtle ease-subtle';

const TONE_CLASS: Record<InlineEditRowValueTone, string> = {
  default: '',
  mono: 'font-mono tracking-wide',
  tabular: 'tabular-nums',
};

/**
 * InlineEditRow — single label/value row with click-to-edit. Hover the
 * row to surface a small pencil button; click the row, double-click the
 * row, or click the pencil to swap the value into a controlled input.
 * Enter or blur commits; Escape cancels.
 *
 * The row is its own controller — it owns the draft state and fires
 * `onCommit(next)` once. Callers persist the change, then update their
 * `value` prop on the next render.
 *
 * Read-only rows (no `onCommit`) drop the pencil and hover surface so
 * the row never advertises an edit affordance that does nothing.
 *
 * The row is one pressable control, so its label and value are plain text
 * inside it: a definition list cannot wrap the interactive element without
 * breaking its own term/description structure. Callers stack rows in a plain
 * container.
 *
 * @example
 * ```tsx
 * <div className='flex flex-col gap-0'>
 *   <InlineEditRow label='Title' value={track.title} onCommit={renameTitle} />
 *   <InlineEditRow label='Key' value={track.key} valueTone='mono' onCommit={updateKey} />
 *   <InlineEditRow label='BPM' value={String(track.bpm)} valueTone='tabular' onCommit={updateBpm} />
 *   <InlineEditRow label='ID' value={track.id} valueTone='tabular' />
 * </div>
 * ```
 */
export function InlineEditRow({
  label,
  value,
  valueTone = 'default',
  onCommit,
  className,
  sourceLabel,
  hideLabel = false,
}: InlineEditRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const rowRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const readOnly = !onCommit;

  useEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      rowRef.current?.focus();
    }
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  function enterEdit() {
    if (readOnly) return;
    setDraft(value);
    setEditing(true);
  }

  function commit() {
    setEditing(false);
    if (!readOnly && draft !== value) onCommit?.(draft);
  }

  function cancel() {
    setEditing(false);
    setDraft(value);
  }

  function onInputKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.stopPropagation();
      restoreFocus.current = true;
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      restoreFocus.current = true;
      e.preventDefault();
      cancel();
    }
  }

  const valueClass = cn(
    'flex-1 min-w-0 text-xs text-secondary-token truncate',
    TONE_CLASS[valueTone]
  );

  const labelClass = hideLabel
    ? 'sr-only'
    : 'w-22 shrink-0 text-2xs text-quaternary-token';

  if (editing) {
    return (
      <CompositeField
        shape='md'
        size='sm'
        surface='field'
        // The field's border and wider gutter hang 3px outside the row (2px
        // here, 1px on its ends), and the value keeps the row's gap, so the
        // text stays put.
        className={cn('-mx-0.5', className)}
      >
        <dt className={cn(labelClass, !hideLabel && '-ms-px')}>{label}</dt>
        <dd
          className={cn(
            valueClass,
            'my-0 -me-px flex min-h-6 items-center gap-2',
            hideLabel ? '-ms-px' : 'ms-1.5'
          )}
        >
          <HostDrawnInput
            ref={inputRef}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={onInputKey}
            aria-label={`Edit ${label}`}
            className='w-full self-stretch'
          />
          <Pencil
            aria-hidden='true'
            className='size-3 shrink-0 text-quaternary-token'
          />
        </dd>
      </CompositeField>
    );
  }

  const rowContent = (
    <>
      <dt className={labelClass}>{label}</dt>
      <dd className='relative m-0 flex min-h-full min-w-0 flex-1 items-center self-stretch'>
        <span
          className={cn(valueClass, readOnly && 'pe-0', !readOnly && 'pe-7')}
        >
          {value || '—'}
        </span>
        {sourceLabel && <span className='sr-only'>{sourceLabel}</span>}
        {!readOnly && (
          <PlainButton
            ref={rowRef}
            type='button'
            onClick={enterEdit}
            onDoubleClick={enterEdit}
            aria-label={`Edit ${label}`}
            className='absolute inset-0 flex w-full cursor-pointer items-center justify-end rounded-md pe-0.5 text-tertiary-token transition-colors duration-subtle ease-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55'
          >
            <Pencil
              aria-hidden='true'
              className='size-3.5 opacity-0 transition-opacity duration-subtle ease-subtle group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100'
              strokeWidth={2.25}
            />
          </PlainButton>
        )}
      </dd>
    </>
  );

  return (
    // One row per definition list item. The term and description stay the
    // structural elements a <dl> owns (a div child of <dl> may hold the pair);
    // the whole value cell is a single native button when the row edits, so
    // there is no nested or overlapping control and no role juggling.
    <div
      className={cn(
        ROW_CLASS,
        readOnly
          ? 'hover:bg-transparent'
          : 'cursor-pointer hover:bg-surface-1/40',
        className
      )}
      title={sourceLabel ?? (readOnly ? undefined : 'Click to edit')}
    >
      {rowContent}
    </div>
  );
}
