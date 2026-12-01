'use client';

import { IconButton, Input, PlainButton, Textarea } from '@jovie/ui';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from '@/components/feedback';
import { useClipboard } from '@/hooks/useClipboard';
import { cn } from '@/lib/utils';

export interface DrawerEditableTextFieldAction {
  readonly id: string;
  readonly ariaLabel: string;
  readonly icon?: ReactNode;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly showWhenEmpty?: boolean;
}

export interface DrawerEditableTextFieldProps {
  readonly label: string;
  readonly value: string | null | undefined;
  readonly editable?: boolean;
  readonly placeholder?: string;
  readonly emptyLabel?: string;
  readonly inputType?: string;
  /** Preserves line breaks; Cmd/Ctrl+Enter or blur commits the draft. */
  readonly multiline?: boolean;
  readonly maxLength?: number;
  readonly monospace?: boolean;
  readonly normalizeValue?: (value: string) => string | null;
  readonly onSave?: (value: string | null) => Promise<void> | void;
  readonly copyValue?: string | null;
  readonly copyLabel?: string;
  readonly actions?: readonly DrawerEditableTextFieldAction[];
  readonly className?: string;
  readonly displayClassName?: string;
  readonly emptyClassName?: string;
  readonly inputClassName?: string;
  /**
   * Controls the density of the display-mode trigger so it can align with
   * sibling static text rows.
   *
   * - `comfortable` (default) renders a padded chip-style trigger suitable
   *   for standalone use.
   * - `inline` removes the display-mode horizontal inset and shrinks the
   *   trigger to the text baseline, keeping hover affordance via a
   *   background chip. Use this inside property grids where editable rows
   *   sit alongside static text rows.
   */
  readonly density?: 'comfortable' | 'inline';
}

/**
 * DrawerEditableTextField — primary reusable edit affordance for entity
 * drawer metadata/property grids (title, ISRC, UPC, external URLs, etc).
 *
 * Supports display / edit mode with blur/Enter commit + Escape cancel.
 * Multiline fields keep Enter for newlines and commit with Cmd/Ctrl+Enter.
 * Includes optional copy + custom actions, density variants for subtraction inside
 * parent drawer chrome, and built-in no-layout-shift placeholders for
 * action slots during edit.
 *
 * Over real prod data in ReleaseMetadata, ContactDetailSidebar,
 * ProfileContactHeader, and other TaskView / entity surfaces.
 *
 * Shell handoff rotation 22: React.memo + canonical focus rings on the
 * edit trigger + all action buttons/links (via @jovie/ui IconButton
 * `inline` variant) + DS subtle motion only + subtraction
 * (density + parent grid chrome) + zero layout shift (existing placeholder
 * logic preserved/enhanced).
 */
// rot 22 after rot 21 InlineEditRow — same locked pattern for the main
// drawer edit surface.
export const DrawerEditableTextField = React.memo(
  function DrawerEditableTextField({
    label,
    value,
    editable = false,
    placeholder,
    emptyLabel = '—',
    inputType = 'text',
    multiline = false,
    maxLength,
    monospace = false,
    normalizeValue,
    onSave,
    copyValue,
    copyLabel,
    actions = [],
    className,
    displayClassName,
    emptyClassName,
    inputClassName,
    density = 'comfortable',
  }: Readonly<DrawerEditableTextFieldProps>) {
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState(value ?? '');
    const inputRef = useRef<HTMLInputElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const editingRef = useRef(false);
    const restoreFocusRef = useRef(false);
    const { copy, isSuccess } = useClipboard();

    const normalize = useMemo(
      () =>
        normalizeValue ??
        ((nextValue: string) => {
          const trimmed = nextValue.trim();
          return trimmed || null;
        }),
      [normalizeValue]
    );

    useEffect(() => {
      editingRef.current = false;
      setIsEditing(false);
      setDraft(value ?? '');
    }, [value]);

    useEffect(() => {
      if (isEditing) {
        const field = multiline ? textareaRef.current : inputRef.current;
        field?.focus();
        field?.select();
      } else if (restoreFocusRef.current) {
        restoreFocusRef.current = false;
        triggerRef.current?.focus();
      }
    }, [isEditing, multiline]);

    const startEditing = useCallback(() => {
      editingRef.current = true;
      setIsEditing(true);
    }, []);

    const commit = useCallback(async () => {
      // A keyboard commit or cancellation can also cause blur. Persist once.
      if (!editingRef.current) return;
      editingRef.current = false;
      if (!editable || !onSave) {
        setIsEditing(false);
        return;
      }

      const nextValue = normalize(draft);
      const currentValue = normalize(value ?? '');
      setIsEditing(false);

      if (nextValue === currentValue) {
        return;
      }

      try {
        await onSave(nextValue);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : `Couldn't update ${label}`
        );
      }
    }, [draft, editable, label, normalize, onSave, value]);

    const cancel = useCallback(() => {
      editingRef.current = false;
      setDraft(value ?? '');
      setIsEditing(false);
    }, [value]);

    const handleCopy = useCallback(async () => {
      const nextValue = copyValue ?? value ?? '';
      if (!nextValue) {
        return;
      }
      await copy(nextValue);
    }, [copy, copyValue, value]);

    const handleCommit = useCallback(() => {
      commit().catch(() => {
        // commit() already reports save failures through toast.
      });
    }, [commit]);

    const handleFieldKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          restoreFocusRef.current = true;
          cancel();
        } else if (
          event.key === 'Enter' &&
          (!multiline || event.metaKey || event.ctrlKey)
        ) {
          event.preventDefault();
          event.stopPropagation();
          restoreFocusRef.current = true;
          handleCommit();
        }
      },
      [cancel, handleCommit, multiline]
    );

    const handleCopyClick = useCallback(() => {
      handleCopy().catch(() => {
        // Copy failures are non-critical and already surfaced by useClipboard.
      });
    }, [handleCopy]);

    const hasValue = Boolean(value);
    const visibleActions = actions.filter(
      action => hasValue || action.showWhenEmpty === true
    );
    const actionSlotIds = [
      ...((copyValue ?? value) ? ['copy'] : []),
      ...visibleActions.map(action => action.id),
    ];
    const displayValue = value || emptyLabel;

    return (
      <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
        <div className='min-w-0 flex-1'>
          {isEditing && editable && multiline ? (
            <Textarea
              ref={textareaRef}
              value={draft}
              rows={3}
              maxLength={maxLength}
              onChange={event => setDraft(event.target.value)}
              onBlur={handleCommit}
              onKeyDown={handleFieldKeyDown}
              placeholder={placeholder ?? emptyLabel}
              aria-label={`Edit ${label}`}
              aria-keyshortcuts='Control+Enter Meta+Enter'
              className={cn(
                'w-full rounded-lg border-(--app-shell-frame-seam) bg-surface-0 px-2.5 text-app text-primary-token',
                monospace && 'font-mono tracking-wider',
                inputClassName
              )}
            />
          ) : null}
          {isEditing && editable && !multiline ? (
            <Input
              ref={inputRef}
              type={inputType}
              value={draft}
              maxLength={maxLength}
              onChange={event => setDraft(event.target.value)}
              onBlur={handleCommit}
              onKeyDown={handleFieldKeyDown}
              placeholder={placeholder ?? emptyLabel}
              aria-label={`Edit ${label}`}
              className={cn(
                'h-7 w-full rounded-lg border-(--app-shell-frame-seam) bg-surface-0 px-2.5 text-app text-primary-token',
                monospace && 'font-mono tracking-wider',
                inputClassName
              )}
            />
          ) : null}
          {editable && !isEditing ? (
            <PlainButton
              ref={triggerRef}
              type='button'
              onClick={startEditing}
              onDoubleClick={startEditing}
              className={cn(
                'flex w-full min-w-0 cursor-text items-center text-left transition-colors duration-subtle ease-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-(--linear-bg-page)',
                density === 'inline'
                  ? // Align the text baseline with sibling static rows by
                    // removing horizontal inset. The hover chip sits over the
                    // text area so editable and static rows share the same
                    // visual grid.
                    'h-auto px-0 py-0 rounded-md hover:bg-surface-0'
                  : multiline
                    ? 'min-h-7 rounded-lg px-2.5 py-1 hover:bg-surface-0'
                    : 'h-7 rounded-lg px-2.5 hover:bg-surface-0',
                density === 'inline' ? undefined : inputClassName,
                'border border-transparent bg-transparent shadow-none',
                !hasValue && 'text-tertiary-token'
              )}
            >
              {/* No aria-label on the trigger: it shadowed the visible value
                  (WCAG 2.5.3 label-in-name). The sr-only prefix comes first so
                  the accessible name ("Edit <label>: <value>") still contains
                  the visible text. */}
              <span className='sr-only'>{`Edit ${label}:`}</span>
              <span
                className={cn(
                  'block min-w-0 text-app text-primary-token',
                  multiline ? 'whitespace-pre-wrap break-words' : 'truncate',
                  monospace && 'font-mono tracking-wider',
                  !hasValue && 'italic text-tertiary-token',
                  displayClassName,
                  !hasValue && emptyClassName
                )}
                title={hasValue ? (value ?? undefined) : undefined}
              >
                {displayValue}
              </span>
            </PlainButton>
          ) : null}
          {editable ? null : (
            <span
              className={cn(
                'block min-w-0 w-full text-app text-primary-token',
                multiline ? 'whitespace-pre-wrap break-words' : 'truncate',
                monospace && 'font-mono tracking-wider',
                !hasValue && 'italic text-tertiary-token',
                displayClassName,
                !hasValue && emptyClassName
              )}
              title={hasValue ? (value ?? undefined) : undefined}
            >
              {displayValue}
            </span>
          )}
        </div>

        {actionSlotIds.length > 0 ? (
          <div
            data-slot='drawer-editable-text-field-actions'
            className='flex shrink-0 items-center gap-0.5'
            aria-hidden={isEditing ? 'true' : undefined}
          >
            {isEditing
              ? actionSlotIds.map(slotId => (
                  <span
                    key={`action-slot-placeholder-${slotId}`}
                    className='h-6 w-6 shrink-0 rounded-md opacity-0'
                  />
                ))
              : null}

            {!isEditing && (copyValue ?? value) ? (
              <IconButton
                size='xs'
                variant='inline'
                fade='visible'
                onClick={event => {
                  event.stopPropagation();
                  handleCopyClick();
                }}
                aria-label={copyLabel ?? `Copy ${label}`}
              >
                {isSuccess ? (
                  <Check className='h-3.5 w-3.5 text-success' />
                ) : (
                  <Copy className='h-3.5 w-3.5 text-tertiary-token' />
                )}
              </IconButton>
            ) : null}

            {isEditing
              ? null
              : visibleActions.map(action =>
                  action.href ? (
                    <a
                      key={action.id}
                      href={action.href}
                      target='_blank'
                      rel='noreferrer'
                      aria-label={action.ariaLabel}
                      className='inline-flex h-6 w-6 items-center justify-center rounded-md text-tertiary-token transition-colors duration-subtle ease-subtle hover:bg-surface-0 hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-(--linear-bg-page)'
                      onClick={event => {
                        event.stopPropagation();
                        action.onClick?.();
                      }}
                    >
                      {action.icon ?? <ExternalLink className='h-3.5 w-3.5' />}
                    </a>
                  ) : (
                    <IconButton
                      size='xs'
                      variant='inline'
                      fade='visible'
                      key={action.id}
                      onClick={event => {
                        event.stopPropagation();
                        action.onClick?.();
                      }}
                      aria-label={action.ariaLabel}
                    >
                      {action.icon ?? (
                        <ExternalLink className='h-3.5 w-3.5 text-tertiary-token' />
                      )}
                    </IconButton>
                  )
                )}
          </div>
        ) : null}
      </div>
    );
  }
);
