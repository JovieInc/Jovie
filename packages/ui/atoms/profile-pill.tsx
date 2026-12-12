'use client';

import * as React from 'react';

import { cn } from '../lib/utils';

export type ProfilePillTone = 'solid' | 'glass';
export type ProfilePillShape = 'compact' | 'card';

const CARD_HIT_SLOT_CLASS_NAME =
  'group press flex h-11 w-full touch-manipulation items-center focus-visible:outline-none disabled:cursor-not-allowed';
const CARD_FACE_CLASS_NAME =
  'flex h-7 w-full items-center justify-center gap-1.5 rounded-full bg-(--profile-mode-card-cta-bg) px-4 text-mid font-medium leading-none text-(--profile-mode-card-cta-fg) transition-opacity duration-subtle group-hover:opacity-90 group-focus-visible:ring-2 group-focus-visible:ring-focus group-disabled:opacity-60';
const COMPACT_CLASS_NAME =
  'press inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-2xs font-semibold leading-none transition-opacity duration-subtle hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/70 disabled:opacity-60';

/**
 * Class names the profile pill paints with, so a routed surface (next/link or
 * an external anchor) can present the same face as the button.
 */
export function profilePillClassName({
  tone = 'solid',
  shape = 'compact',
}: {
  readonly tone?: ProfilePillTone;
  readonly shape?: ProfilePillShape;
} = {}): string {
  if (shape === 'card') return CARD_HIT_SLOT_CLASS_NAME;
  return cn(
    COMPACT_CLASS_NAME,
    tone === 'glass'
      ? 'profile-glass-pill'
      : 'bg-btn-primary text-btn-primary-foreground shadow-sm'
  );
}

/** Face of the card-shaped pill; the 44px hit slot wraps it. */
export const profilePillCardFaceClassName = CARD_FACE_CLASS_NAME;

export interface ProfilePillProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** Solid action face or the frosted glass face. */
  readonly tone?: ProfilePillTone;
  /** Compact 44px pill, or the card row whose 28px face sits in a 44px slot. */
  readonly shape?: ProfilePillShape;
  readonly type?: 'button' | 'submit';
}

/**
 * The 44px profile action pill. It owns its own face because a text Button's
 * sizes stop at 28px; the hit slot is the control, the face sits inside it.
 */
export const ProfilePill = React.forwardRef<
  HTMLButtonElement,
  ProfilePillProps
>(function ProfilePill(
  { tone = 'solid', shape = 'compact', className, children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      data-profile-pill=''
      data-tone={tone}
      data-shape={shape}
      className={cn('press', profilePillClassName({ tone, shape }), className)}
      {...props}
    >
      {shape === 'card' ? (
        <span className={CARD_FACE_CLASS_NAME}>{children}</span>
      ) : (
        children
      )}
    </button>
  );
});
ProfilePill.displayName = 'ProfilePill';
