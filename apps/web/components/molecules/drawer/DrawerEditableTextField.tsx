'use client';

import { IconButton, Input, PlainButton, Textarea } from '@jovie/ui';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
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
    const savingRef = useRef(false);
    const feedbackId = useId();
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [editValue, setEditValue] = useState(value);
    const hasConflict = isEditing && value !== editValue && !isSaving;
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
      if (editingRef.current || savingRef.current) return;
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
      setEditValue(value);
      setDraft(value ?? '');
      setSaveError(null);
      setIsEditing(true);
    }, [value]);

    const commit = useCallback(
      async (overwrite = false) => {
        if (
          !editingRef.current ||
          savingRef.current ||
          (hasConflict && !overwrite)
        )
          return;
        if (!editable || !onSave) {
          editingRef.current = false;
          setIsEditing(false);
          return;
        }
        const nextValue = normalize(draft);
        if (nextValue === normalize(value ?? '')) {
          editingRef.current = false;
          setIsEditing(false);
          return;
        }
        savingRef.current = true;
        setIsSaving(true);
        setSaveError(null);
        try {
          await onSave(nextValue);
          editingRef.current = false;
          setIsEditing(false);
        } catch (error) {
          restoreFocusRef.current = false;
          setSaveError(
            error instanceof Error ? error.message : `Couldn't update ${label}`
          );
        } finally {
          savingRef.current = false;
          setIsSaving(false);
        }
      },
      [draft, editable, hasConflict, label, normalize, onSave, value]
    );

    const cancel = useCallback(() => {
      if (savingRef.current) return;
      editingRef.current = false;
      setDraft(value ?? '');
      setSaveError(null);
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
        // commit() retains and reports recoverable save failures locally.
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

    const rowClassName = cn(
      'flex w-full min-w-0 items-center text-left',
      density === 'inline'
        ? // Align the text baseline with sibling static rows by removing the
          // horizontal inset. The hover chip sits over the text area so
          // editable and static rows share the same visual grid.
          'h-auto px-0 py-0 rounded-md'
        : multiline
          ? 'min-h-7 rounded-lg px-2.5 py-1'
          : 'h-7 rounded-lg px-2.5',
      density === 'inline' ? undefined : inputClassName,
      'border border-transparent bg-transparent shadow-none'
    );
    const valueClassName = (filled: boolean) =>
      cn(
        'block min-w-0 text-app text-primary-token',
        multiline ? 'whitespace-pre-wrap break-words' : 'truncate',
        monospace && 'font-mono tracking-wider',
        !filled && 'italic text-tertiary-token',
        displayClassName,
        !filled && emptyClassName
      );
    // The field's inset is what its overlay adds around the row, so the text
    // sits on the same pixels in both states.
    const fieldClassName = cn(
      'h-full w-full rounded-lg border-(--app-shell-frame-seam) bg-surface-0 py-1 text-app text-primary-token',
      density === 'inline' ? 'px-2' : 'px-2.5',
      monospace && 'font-mono tracking-wider',
      inputClassName
    );
    const fieldProps = {
      value: draft,
      onChange: (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
      ) => setDraft(event.target.value),
      onBlur: () => {
        restoreFocusRef.current = false;
        if (!saveError && !hasConflict) handleCommit();
      },
      readOnly: isSaving,
      'aria-busy': isSaving,
      'aria-invalid': Boolean(saveError),
      'aria-describedby':
        isSaving || saveError || hasConflict ? feedbackId : undefined,
      onKeyDown: handleFieldKeyDown,
      placeholder: placeholder ?? emptyLabel,
      'aria-label': `Edit ${label}`,
    };

    return (
      <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
        <div className='relative min-w-0 flex-1'>
          {isEditing && editable ? (
            // The display row stays in the layout, hidden, and the field lies
            // over it. So the row keeps its size and the text its place.
            <div className='relative' data-slot='drawer-editable-text-field'>
              <div
                aria-hidden='true'
                className={cn(rowClassName, 'invisible')}
                data-slot='drawer-editable-text-field-row'
              >
                <span className={valueClassName(draft !== '')}>
                  {multiline
                    ? // A last line break needs something after it to count.
                      `${draft || emptyLabel}${draft.endsWith('\n') ? ' ' : ''}`
                    : displayValue}
                </span>
              </div>
              <div
                className={cn(
                  'absolute [&>div]:h-full',
                  density === 'inline' ? '-inset-x-2 -inset-y-1' : 'inset-0'
                )}
              >
                {multiline ? (
                  <Textarea
                    ref={textareaRef}
                    maxLength={maxLength}
                    resizable={false}
                    aria-keyshortcuts='Control+Enter Meta+Enter'
                    {...fieldProps}
                    className={cn(
                      fieldClassName,
                      'min-h-0 overflow-hidden whitespace-pre-wrap break-words'
                    )}
                  />
                ) : (
                  <Input
                    ref={inputRef}
                    type={inputType}
                    maxLength={maxLength}
                    {...fieldProps}
                    className={cn(fieldClassName, 'sm:h-full')}
                  />
                )}
              </div>
            </div>
          ) : null}
          {isEditing && (isSaving || saveError || hasConflict) ? (
            <div
              id={feedbackId}
              // Floats over the rows below. Saving or failing never moves them.
              className={
                saveError || hasConflict
                  ? 'absolute inset-x-0 top-full z-10 mt-2 rounded-lg border border-subtle bg-surface-2 px-2.5 py-2 text-xs text-secondary-token shadow-popover'
                  : 'sr-only'
              }
            >
              {isSaving ? <span role='status'>Saving…</span> : null}
              {saveError ? <p role='alert'>{saveError}</p> : null}
              {hasConflict ? (
                <p role='status' className='text-pretty'>
                  This value changed elsewhere. Your draft is preserved.
                </p>
              ) : null}
              <div className='flex flex-wrap gap-2'>
                <PlainButton
                  className='min-h-7 px-1'
                  tabIndex={saveError || hasConflict ? undefined : -1}
                  aria-disabled={isSaving}
                  onBlur={() => {
                    restoreFocusRef.current = false;
                  }}
                  type='button'
                  aria-label={
                    hasConflict
                      ? `Save draft for ${label}`
                      : `Retry saving ${label}`
                  }
                  onClick={() => {
                    if (savingRef.current) return;
                    restoreFocusRef.current = true;
                    void commit(hasConflict);
                  }}
                >
                  {hasConflict ? 'Save draft' : 'Retry'}
                </PlainButton>
                <PlainButton
                  className='min-h-7 px-1'
                  tabIndex={saveError || hasConflict ? undefined : -1}
                  aria-disabled={isSaving}
                  onBlur={() => {
                    restoreFocusRef.current = false;
                  }}
                  type='button'
                  aria-label={`Discard draft for ${label}`}
                  onClick={() => {
                    if (savingRef.current) return;
                    restoreFocusRef.current = true;
                    cancel();
                  }}
                >
                  Discard draft
                </PlainButton>
              </div>
            </div>
          ) : null}
          {editable && !isEditing ? (
            <PlainButton
              ref={triggerRef}
              type='button'
              onClick={startEditing}
              onDoubleClick={startEditing}
              className={cn(
                rowClassName,
                'cursor-text transition-colors duration-subtle ease-subtle hover:bg-surface-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-(--linear-bg-page)',
                !hasValue && 'text-tertiary-token'
              )}
            >
              {/* No aria-label on the trigger: it shadowed the visible value
                  (WCAG 2.5.3 label-in-name). The sr-only prefix comes first so
                  the accessible name ("Edit <label>: <value>") still contains
                  the visible text. */}
              <span className='sr-only'>{`Edit ${label}:`}</span>
              <span
                className={valueClassName(hasValue)}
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
