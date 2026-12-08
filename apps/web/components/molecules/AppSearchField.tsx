'use client';

import { IconButton, Input } from '@jovie/ui';
import { CompositeField } from '@jovie/ui/atoms/composite-field';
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
  readonly autoFocus?: boolean;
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
  autoFocus = false,
  inputRef,
  showClearButton = true,
  className,
  inputClassName,
  inputProps,
}: AppSearchFieldProps) {
  const internalInputRef = React.useRef<HTMLInputElement>(null);
  React.useImperativeHandle(inputRef, () => internalInputRef.current!, []);

  return (
    <CompositeField
      shape='pill'
      size='sm'
      surface='shell'
      className={className}
    >
      <Search className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
      <Input
        ref={internalInputRef}
        autoFocus={autoFocus}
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
          'h-full appearance-none border-0 bg-transparent px-0 text-app tracking-tight text-secondary-token shadow-none ring-0 placeholder:text-tertiary-token focus-visible:border-0 focus-visible:ring-0 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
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
