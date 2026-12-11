'use client';

import * as React from 'react';
import { cn } from '../lib/utils';

export interface ImageAnnotationSurfaceProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    'type' | 'aria-label' | 'style'
  > {
  /** Accessible name for the annotated image, e.g. "Capture A canvas, pin tool". */
  readonly ariaLabel: string;
  /** Id of the visible text that explains the keyboard contract. */
  readonly ariaDescribedBy?: string;
  /** CSS aspect ratio of the reviewed image, e.g. `1280 / 720`. */
  readonly aspectRatio: string;
  readonly testId?: string;
  /**
   * Why the frame cannot be annotated right now (a read-only role, a stale
   * revision). Associated with the frame through `aria-describedby`, so the
   * disabled state explains itself to keyboard and screen-reader users.
   */
  readonly disabledReason?: string;
  /** Focus entered or left the frame. */
  readonly onFocusChange?: (focused: boolean) => void;
}

/**
 * The pressable shell of an image-annotation surface: one native button whose
 * box is the image box. It owns button semantics, the image frame's sizing,
 * radius, border, surface and focus ring, and passes pointer and keyboard
 * events straight through so the caller keeps the annotation behaviour.
 *
 * It owns no cursor idiom, no point mapping and no annotation state: those
 * belong to the product surface that composes it.
 */
export const ImageAnnotationSurface = React.forwardRef<
  HTMLButtonElement,
  ImageAnnotationSurfaceProps
>(function ImageAnnotationSurface(
  {
    ariaLabel,
    ariaDescribedBy,
    aspectRatio,
    testId,
    disabledReason,
    className,
    children,
    onFocusChange,
    onFocus,
    onBlur,
    ...props
  },
  ref
) {
  const reasonId = React.useId();
  const describedBy =
    [ariaDescribedBy, props.disabled && disabledReason ? reasonId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <button
      ref={ref}
      type='button'
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      data-slot='image-annotation-surface'
      data-testid={testId}
      className={cn(
        'press relative block w-full overflow-hidden rounded-lg border border-subtle bg-surface-1 p-0 outline-none focus-visible:ring-2 focus-visible:ring-focus',
        className
      )}
      style={{ aspectRatio }}
      onFocus={event => {
        onFocusChange?.(true);
        onFocus?.(event);
      }}
      onBlur={event => {
        onFocusChange?.(false);
        onBlur?.(event);
      }}
      {...props}
    >
      {children}
      {props.disabled && disabledReason ? (
        // Announced through aria-describedby, so the read-only state reaches
        // screen-reader and keyboard users instead of only a hover title.
        <span id={reasonId} className='sr-only'>
          {disabledReason}
        </span>
      ) : null}
    </button>
  );
});

ImageAnnotationSurface.displayName = 'ImageAnnotationSurface';
