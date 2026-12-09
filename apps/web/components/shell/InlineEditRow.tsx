'use client';

import { CompositeField, HostDrawnInput, IconButton } from '@jovie/ui';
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
  const rowRef = useRef<HTMLDivElement>(null);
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
        className={className}
      >
        <div className='flex min-w-0 flex-1 items-center gap-3 px-2'>
          <span className={labelClass}>{label}</span>
          <div className={valueClass}>
            <HostDrawnInput
              ref={inputRef}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onInputKey}
              aria-label={`Edit ${label}`}
              className='w-full'
            />
          </div>
          <Pencil
            aria-hidden='true'
            className='size-3 shrink-0 text-quaternary-token'
          />
        </div>
      </CompositeField>
    );
  }

  return (
    // The pencil is a sibling of the pressable row, not a child: a button
    // nested inside the row's role='button' is invalid and confusing to
    // screen readers. The row stays the single keyboard control; the pencil
    // is the pointer affordance that sits over its trailing edge.
    <div className='group group/row relative'>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: role is conditionally 'button' — static analysis can't resolve the ternary */}
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: same — handlers route to enterEdit only when non-readOnly */}
      <div
        ref={rowRef}
        className={cn(
          'flex items-center gap-3 h-app-control-sm px-2 rounded-lg transition-colors duration-subtle ease-subtle',
          readOnly
            ? 'hover:bg-transparent'
            : 'cursor-pointer pe-8 hover:bg-surface-1/40',
          className
        )}
        onClick={readOnly ? undefined : enterEdit}
        onDoubleClick={readOnly ? undefined : enterEdit}
        onKeyDown={
          readOnly
            ? undefined
            : e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  enterEdit();
                }
              }
        }
        role={readOnly ? undefined : 'button'}
        tabIndex={readOnly ? undefined : 0}
        title={sourceLabel ?? (readOnly ? undefined : 'Click to edit')}
      >
        <span className={labelClass}>{label}</span>
        <span className={valueClass}>{value || '—'}</span>
        {sourceLabel && <span className='sr-only'>{sourceLabel}</span>}
      </div>
      {!readOnly && (
        <IconButton
          type='button'
          size='xs'
          variant='ghost'
          fade='parent'
          tabIndex={-1}
          onClick={enterEdit}
          aria-label={`Edit ${label}`}
          className='absolute end-2 top-1/2 -translate-y-1/2'
        >
          <Pencil strokeWidth={2.25} />
        </IconButton>
      )}
    </div>
  );
}
