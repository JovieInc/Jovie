/**
 * Pure rules for the floating composer (state S4). No React, no DOM.
 *
 * The floating composer exists only where no page composer does. It is input
 * only: sending navigates to the main chat page, so there is never a
 * transcript, a reply or a panel outside chat.
 */
import { APP_ROUTES } from '@/constants/routes';

/** Gestures (Attend) are rate-limited to one per 2 s. */
export const O_GESTURE_BUDGET_MS = 2000;

/** Routes that mount their own chat composer. Ovie Home is the chat page. */
const PAGE_COMPOSER_ROOTS: readonly string[] = [
  APP_ROUTES.CHAT,
  APP_ROUTES.ADMIN_CHAT,
];

function trimSlash(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

/**
 * True on the routes whose page renders a composer: Jovie chat (and its
 * conversations), Ovie Home `/app/ov` and `/app/ov/chat`. On these the
 * floating composer must never render, so there is one composer at a time.
 */
export function hasPageComposerRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  const path = trimSlash(pathname.split(/[?#]/)[0] ?? '');
  if (path === APP_ROUTES.OV) return true;
  return PAGE_COMPOSER_ROOTS.some(
    root => path === root || path.startsWith(`${root}/`)
  );
}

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
