import { cn } from '@/lib/utils';

/**
 * One box for reading and editing (JOV-18360): the field lies over the row and
 * takes its size, so a row keeps its height when it turns editable.
 */
export function editableTextFieldStyles({
  density,
  multiline,
  monospace,
  inputClassName,
  displayClassName,
  emptyClassName,
}: {
  readonly density?: string;
  readonly multiline?: boolean;
  readonly monospace?: boolean;
  readonly inputClassName?: string;
  readonly displayClassName?: string;
  readonly emptyClassName?: string;
}) {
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
    inputClassName,
    multiline
      ? 'min-h-0 overflow-hidden whitespace-pre-wrap break-words'
      : 'sm:h-full'
  );
  const overlayClassName = cn(
    'absolute [&>div]:h-full',
    density === 'inline' ? '-inset-x-2 -inset-y-1' : 'inset-0'
  );

  return { rowClassName, valueClassName, fieldClassName, overlayClassName };
}
