'use client';

import * as React from 'react';

import { cn } from '../lib/utils';

export type HostDrawnTrack = 'compact';

export interface HostDrawnInputProps
  extends React.ComponentPropsWithoutRef<'input'> {
  /**
   * Keep the native control for keyboard, forms and assistive technology but
   * hide it visually (`sr-only`), because a custom surface stands in for it,
   * such as the label of a choice chip.
   */
  readonly visuallyHidden?: boolean;
  /**
   * Compact range track. Height lives on this control because callers must
   * not restyle it with `h-*`. Not the native `size` attribute, which is a
   * character width.
   */
  readonly track?: HostDrawnTrack;
}

export interface HostDrawnSelectProps
  extends React.ComponentPropsWithoutRef<'select'> {
  /**
   * Keep the native listbox for assistive technology but hide it visually
   * (`sr-only`), because custom result rows stand in for it.
   */
  readonly visuallyHidden?: boolean;
}

export type HostDrawnTextareaProps = React.ComponentPropsWithoutRef<'textarea'>;

/**
 * A native input that paints nothing of its own. Its host draws it: a field
 * shell that owns the surface and the `focus-within` ring, or a chip label
 * that paints the selected and `:has(:focus-visible)` states. `className`
 * carries the host's own layout classes. Inside a `CompositeField` the
 * control inherits the host's type and colour and paints no fill, border or
 * padding (`[data-host-drawn]` in apps/web globals.css), so set type and
 * colour on a plain element around the field. Use `Input` whenever the
 * field draws its own surface.
 */
export const HostDrawnInput = React.forwardRef<
  HTMLInputElement,
  HostDrawnInputProps
>(function HostDrawnInput(
  { visuallyHidden = false, track, className, ...props },
  ref
) {
  const trackClass = track === 'compact' ? 'h-1.5' : undefined;
  return (
    <input
      ref={ref}
      data-host-drawn=''
      className={
        visuallyHidden || track
          ? cn(trackClass, visuallyHidden && 'sr-only', className)
          : className || undefined
      }
      {...props}
    />
  );
});

/**
 * A native select that paints nothing of its own. Its host stylesheet draws
 * it (a marketing selector class), or it stays visually hidden as the listbox
 * a custom result list mirrors. Use `NativeSelect` whenever the select draws
 * its own field surface.
 */
export const HostDrawnSelect = React.forwardRef<
  HTMLSelectElement,
  HostDrawnSelectProps
>(function HostDrawnSelect(
  { visuallyHidden = false, className, ...props },
  ref
) {
  return (
    <select
      ref={ref}
      data-host-drawn=''
      className={
        visuallyHidden ? cn('sr-only', className) : className || undefined
      }
      {...props}
    />
  );
});

/**
 * A native textarea that paints nothing of its own: a chat composer, an
 * inline note or lyric line whose `CompositeField` host draws the surface
 * and the focus ring. `className` carries layout classes only; type and
 * colour come from the host. Use `Textarea` whenever the field draws its own
 * surface.
 */
export const HostDrawnTextarea = React.forwardRef<
  HTMLTextAreaElement,
  HostDrawnTextareaProps
>(function HostDrawnTextarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      data-host-drawn=''
      className={className || undefined}
      {...props}
    />
  );
});
