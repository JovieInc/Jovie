/**
 * Pure rules for the floating composer (state S4). No React, no DOM.
 *
 * The floating composer exists only where no page composer does. It is input
 * only: sending navigates to the main chat page, so there is never a
 * transcript, a reply or a panel outside chat.
 */

/** Gestures (Settle, Attend, Breath) are rate-limited to one per 2 s. */
export const O_GESTURE_BUDGET_MS = 2000;

/** Where a sent message goes: the main chat page of the current workspace. */
export function floatingComposerHref(chatHref: string, text: string): string {
  const message = text.trim();
  if (!message) return chatHref;
  return `${chatHref}?q=${encodeURIComponent(message)}`;
}

/**
 * An open, empty, unfocused composer compacts into the O when play starts.
 * A draft or a focused caret is never interrupted (the plan's typing rule).
 */
export function shouldCompactOnPlay(input: {
  readonly draft: string;
  readonly focusInside: boolean;
}): boolean {
  return input.draft.trim().length === 0 && !input.focusInside;
}

/**
 * Attend plays only for a pointer-initiated open, never while a text field
 * has focus, and at most once per gesture budget.
 */
export function canAttend(input: {
  readonly origin: 'pointer' | 'keyboard';
  readonly now: number;
  readonly lastGestureAt: number;
  readonly editableFocused: boolean;
}): boolean {
  return (
    input.origin === 'pointer' &&
    !input.editableFocused &&
    input.now - input.lastGestureAt >= O_GESTURE_BUDGET_MS
  );
}

let lastGestureAt = Number.NEGATIVE_INFINITY;

export type OGestureKind = 'settle' | 'attend' | 'breath';

/**
 * The persona budget: one gesture per 2 s across Settle, Attend and Breath.
 * No gesture from the keyboard, none while a text field has focus (Breath on
 * the composer's own mark is the one exception), none during a move or a
 * flip, and none under reduced motion.
 */
export function canGesture(input: {
  readonly kind: OGestureKind;
  readonly origin: 'pointer' | 'keyboard' | 'event';
  readonly now: number;
  readonly lastGestureAt: number;
  readonly editableFocused: boolean;
  readonly moving?: boolean;
  readonly reducedMotion?: boolean;
}): boolean {
  return (
    input.origin !== 'keyboard' &&
    !input.moving &&
    !input.reducedMotion &&
    (input.kind === 'breath' || !input.editableFocused) &&
    input.now - input.lastGestureAt >= O_GESTURE_BUDGET_MS
  );
}

/** Checks the budget and, when the gesture may play, spends it. */
export function claimGesture(input: {
  readonly kind: OGestureKind;
  readonly origin: 'pointer' | 'keyboard' | 'event';
  readonly now: number;
  readonly editableFocused: boolean;
  readonly moving?: boolean;
  readonly reducedMotion?: boolean;
}): boolean {
  if (!canGesture({ ...input, lastGestureAt })) return false;
  lastGestureAt = input.now;
  return true;
}

/** True while the user has asked the OS for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** True while a text field, textarea or editable region has focus. */
export function isEditableFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    (active.isContentEditable ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLInputElement)
  );
}

/** Checks the budget and, when Attend may play, spends it. */
export function claimAttend(input: {
  readonly origin: 'pointer' | 'keyboard';
  readonly now: number;
  readonly editableFocused: boolean;
}): boolean {
  if (!canAttend({ ...input, lastGestureAt })) return false;
  lastGestureAt = input.now;
  return true;
}

export function resetGestureBudget(): void {
  lastGestureAt = Number.NEGATIVE_INFINITY;
}
