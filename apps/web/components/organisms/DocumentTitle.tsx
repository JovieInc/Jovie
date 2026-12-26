'use client';

import {
  type FocusEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
} from 'react';
import styles from './DocumentTitle.module.css';

// Text inputs and contenteditable match :focus-visible even after a click.
// Remember the originating field only until focus leaves it.
export const documentFields = {
  className: styles.fields,
  onPointerDownCapture(event: PointerEvent<HTMLElement>) {
    if (event.target instanceof Element) {
      event.target
        .closest('input, textarea, [contenteditable]')
        ?.setAttribute('data-pointer-edit', '');
    }
  },
  onBlurCapture(event: FocusEvent<HTMLElement>) {
    event.target.removeAttribute('data-pointer-edit');
  },
};

export function DocumentTitle({
  id,
  label,
  value,
  placeholder,
  onChange,
  onMount,
}: Readonly<{
  id?: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (title: string) => void;
  onMount?: (node: HTMLDivElement | null) => void;
}>) {
  const field = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Leave the browser's selection and undo stack alone during local edits.
    const node = field.current;
    if (node && node.textContent !== value) node.textContent = value;
  }, [value]);
  useLayoutEffect(() => {
    onMount?.(field.current);
    return () => onMount?.(null);
  }, [onMount]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: A wrapping plaintext heading needs contenteditable and an explicit accessible role.
    <div
      ref={field}
      id={id}
      role='textbox'
      aria-label={label}
      aria-placeholder={placeholder}
      contentEditable='plaintext-only'
      tabIndex={0}
      className='min-w-0 flex-1 whitespace-pre-wrap text-2xl leading-tight font-semibold tracking-tight text-primary-token [overflow-wrap:anywhere] sm:text-[1.75rem] empty:before:pointer-events-none empty:before:text-tertiary-token empty:before:content-[attr(aria-placeholder)]'
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing)
          event.preventDefault();
      }}
      onInput={event => {
        const node = event.currentTarget;
        const title = (node.textContent ?? '').replace(/[\r\n]+/g, ' ');
        if (!title || node.textContent !== title) node.textContent = title;
        onChange(title);
      }}
    />
  );
}
