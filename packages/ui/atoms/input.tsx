'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '../lib/utils';

const inputVariants = cva(
  [
    'flex w-full rounded-full border border-subtle bg-surface-1 px-3',
    'text-base font-normal tracking-normal text-primary-token sm:text-app',
    'file:border-0 file:bg-transparent file:text-sm file:font-medium',
    'placeholder:text-tertiary-token',
    'hover:border-default',
    'focus-visible:outline-none focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/25 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
    'disabled:cursor-not-allowed disabled:opacity-[var(--state-disabled-opacity)]',
    'transition-[background-color,border-color,box-shadow,color,opacity] duration-subtle ease-subtle motion-reduce:transition-none',
  ],
  {
    variants: {
      variant: {
        default: '',
        error:
          'border-error hover:border-error focus-visible:border-error focus-visible:ring-error/25',
        success:
          'border-success hover:border-success focus-visible:border-success focus-visible:ring-success/25',
      },
      inputSize: {
        sm: 'h-11 px-2 py-1 sm:h-7 sm:text-xs',
        md: 'h-11 px-3 py-1.5 sm:h-8',
        lg: 'h-11 px-3.5 py-2 sm:h-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      inputSize: 'md',
    },
  }
);

type ValidationState = 'valid' | 'invalid' | 'pending' | null;

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    VariantProps<typeof inputVariants> {
  /**
   * Loading state - shows spinner
   */
  readonly loading?: boolean;
  /**
   * Status icon to display (e.g., check mark for validation)
   */
  readonly statusIcon?: React.ReactNode;
  /**
   * Trailing content (e.g., action button)
   */
  readonly trailing?: React.ReactNode;
  /**
   * Label text for the input
   */
  readonly label?: string;
  /**
   * Error message to display below the input
   */
  readonly error?: string;
  /**
   * Help text to display below the input
   */
  readonly helpText?: string;
  /**
   * Validation state for styling (overrides variant when set)
   */
  readonly validationState?: ValidationState;
  /**
   * Size variant (alias for inputSize for migration compatibility)
   */
  readonly size?: 'sm' | 'md' | 'lg';
}

/**
 * Input component with comprehensive validation, loading states, and accessibility.
 * Built on native HTML input with enhanced features for forms.
 */

// Inline-end padding for the trailing slot (logical, so it mirrors in RTL)
function getPaddingEnd(
  inputSize: InputProps['inputSize']
): 'pe-8' | 'pe-12' | 'pe-10' {
  if (inputSize === 'sm') return 'pe-8';
  if (inputSize === 'lg') return 'pe-12';
  return 'pe-10';
}

// Inline-end offset for the trailing slot (logical, so it mirrors in RTL)
function getEndPosition(
  inputSize: InputProps['inputSize']
): 'end-2' | 'end-3' | 'end-2.5' {
  if (inputSize === 'sm') return 'end-2';
  if (inputSize === 'lg') return 'end-3';
  return 'end-2.5';
}

// Helper function to get spinner size class based on inputSize
function getSpinnerSize(
  inputSize: InputProps['inputSize']
): 'h-3 w-3' | 'h-5 w-5' | 'h-4 w-4' {
  if (inputSize === 'sm') return 'h-3 w-3';
  if (inputSize === 'lg') return 'h-5 w-5';
  return 'h-4 w-4';
}

// Generate unique IDs for accessibility
function useInputIds(providedId?: string) {
  const uniqueId = React.useId();
  const id = providedId || `input-${uniqueId}`;
  return {
    id,
    errorId: `${id}-error`,
    helpTextId: `${id}-help`,
  };
}

// Determine validation state from props
function getValidationState({
  validationState,
  error,
  ariaInvalid,
  loading,
}: {
  validationState?: ValidationState;
  error?: string;
  ariaInvalid?: React.InputHTMLAttributes<HTMLInputElement>['aria-invalid'];
  loading?: boolean;
}) {
  const isInvalid =
    validationState === 'invalid' ||
    Boolean(error) ||
    ariaInvalid === true ||
    ariaInvalid === 'true' ||
    ariaInvalid === 'grammar' ||
    ariaInvalid === 'spelling';
  return {
    isInvalid,
    isPending: validationState === 'pending' || loading,
  };
}

// Build aria-describedby attribute
function getDescribedByIds({
  ariaDescribedBy,
  helpText,
  error,
  helpTextId,
  errorId,
}: {
  ariaDescribedBy?: string;
  helpText?: string;
  error?: string;
  helpTextId: string;
  errorId: string;
}) {
  const ids: string[] = [];
  if (ariaDescribedBy) ids.push(ariaDescribedBy);
  if (helpText) ids.push(helpTextId);
  if (error) ids.push(errorId);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

// Determine variant based on validation state
function getVariantFromValidation(
  variant: InputProps['variant'],
  validationState?: ValidationState,
  error?: string
): InputProps['variant'] {
  if (validationState === 'invalid' || error) return 'error';
  if (validationState === 'valid') return 'success';
  return variant;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type = 'text',
      variant,
      inputSize,
      size,
      loading,
      statusIcon,
      trailing,
      disabled,
      label,
      error,
      helpText,
      validationState,
      'aria-invalid': ariaInvalid,
      'aria-busy': ariaBusy,
      'aria-describedby': ariaDescribedBy,
      ...props
    },
    ref
  ) => {
    // Support both inputSize and size props (size is alias for migration)
    const effectiveSize = inputSize ?? size;
    const { id, errorId, helpTextId } = useInputIds(props.id);
    const hasRightContent = loading || statusIcon || trailing;
    const { isInvalid, isPending } = getValidationState({
      validationState,
      error,
      ariaInvalid,
      loading,
    });
    const effectiveVariant = isInvalid
      ? 'error'
      : getVariantFromValidation(variant, validationState, error);
    const effectiveAriaInvalid =
      ariaInvalid === 'grammar' || ariaInvalid === 'spelling'
        ? ariaInvalid
        : isInvalid || undefined;
    const effectiveAriaBusy = isPending ? true : ariaBusy;
    const describedBy = getDescribedByIds({
      ariaDescribedBy,
      helpText,
      error,
      helpTextId,
      errorId,
    });

    // A hidden field carries form data, not UI: no wrapper box, so it never
    // takes a share of a flex row it sits in (homepage claim bar, 2026-11-29).
    if (type === 'hidden') {
      return <input ref={ref} type='hidden' {...props} />;
    }

    const inputElement = (
      <div className='relative w-full'>
        <input
          id={id}
          type={type}
          className={cn(
            inputVariants({
              variant: effectiveVariant,
              inputSize: effectiveSize,
            }),
            hasRightContent && getPaddingEnd(effectiveSize),
            className
          )}
          ref={ref}
          // Loading freezes the value but keeps focus; native disabled drops it.
          disabled={disabled}
          readOnly={loading || undefined}
          aria-invalid={effectiveAriaInvalid}
          aria-busy={effectiveAriaBusy}
          aria-describedby={describedBy}
          {...props}
        />

        {/* Right content container */}
        {hasRightContent && (
          <div
            className={cn(
              'absolute top-1/2 -translate-y-1/2 flex items-center gap-1',
              getEndPosition(effectiveSize)
            )}
          >
            {/* Loading spinner - decorative since input has aria-busy */}
            {isPending && (
              <span
                className={cn(
                  'animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent',
                  'text-secondary-token',
                  getSpinnerSize(effectiveSize)
                )}
                aria-hidden='true'
              />
            )}

            {/* Status icon */}
            {statusIcon && !isPending && (
              <div className='text-secondary-token'>{statusIcon}</div>
            )}

            {/* Trailing content */}
            {trailing && <div>{trailing}</div>}
          </div>
        )}
      </div>
    );

    // If we have label, error, or helpText, wrap in a container
    if (label || error || helpText) {
      return (
        <div className='space-y-1.5'>
          {label && (
            <label
              htmlFor={id}
              className='text-sm font-medium text-primary-token'
            >
              {label}
              {props.required && (
                <span className='text-destructive ms-1' aria-hidden='true'>
                  *
                </span>
              )}
              {props.required && <span className='sr-only'>(required)</span>}
            </label>
          )}

          {helpText && (
            <p id={helpTextId} className='text-xs text-tertiary-token'>
              {helpText}
            </p>
          )}

          {inputElement}

          {/* role=alert announces the error once; no aria-live wrapper too. */}
          <div className='min-h-5'>
            {error && (
              <p id={errorId} className='text-sm text-destructive' role='alert'>
                {error}
              </p>
            )}
          </div>
        </div>
      );
    }

    return inputElement;
  }
);
Input.displayName = 'Input';

export { Input, inputVariants };
