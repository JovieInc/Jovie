'use client';

import { CompositeField, HostDrawnInput, IconButton } from '@jovie/ui';
import { Search, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** Native input attrs merged onto `@jovie/ui` `Input` (excludes conflicting `size`). */
export type AppSearchFieldInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'size' | 'value' | 'defaultValue' | 'onChange' | 'className'
> & {
  readonly 'data-primary-focus-target'?: string;
};

export interface AppSearchFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onClear?: () => void;
  readonly onEscape?: () => void;
  readonly placeholder?: string;
  readonly ariaLabel: string;
  /** Move focus into the field when it mounts, for a field the user opened. */
  readonly focusOnMount?: boolean;
  readonly inputRef?: React.Ref<HTMLInputElement>;
  readonly showClearButton?: boolean;
  readonly className?: string;
  readonly inputClassName?: string;
  readonly inputProps?: AppSearchFieldInputProps;
}

export function AppSearchField({
  value,
  onChange,
  onClear,
  onEscape,
  placeholder = 'Search…',
  ariaLabel,
  focusOnMount = false,
  inputRef,
  showClearButton = true,
  className,
  inputClassName,
  inputProps,
}: AppSearchFieldProps) {
  const internalInputRef = React.useRef<HTMLInputElement>(null);
  React.useImperativeHandle(inputRef, () => internalInputRef.current!, []);

  React.useEffect(() => {
    if (!focusOnMount) return;
    internalInputRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  return (
    <CompositeField
      shape='pill'
      size='sm'
      surface='shell'
      className={cn('min-w-0', className)}
    >
      <Search className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
      <HostDrawnInput
        ref={internalInputRef}
        type='search'
        data-app-search-field='true'
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') onEscape?.();
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        {...inputProps}
        className={cn(
          'min-w-0 flex-1 self-stretch appearance-none text-app tracking-tight text-secondary-token placeholder:text-tertiary-token',
          '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
          inputClassName
        )}
      />
      {showClearButton && value ? (
        <IconButton
          size='sm'
          variant='control'
          type='button'
          ariaLabel='Clear search'
          className='border-transparent bg-transparent text-tertiary-token hover:border-transparent hover:bg-surface-1 hover:text-secondary-token'
          onClick={() => {
            internalInputRef.current?.focus({ preventScroll: true });
            onChange('');
            onClear?.();
          }}
        >
          <X />
        </IconButton>
      ) : null}
    </CompositeField>
  );
}
