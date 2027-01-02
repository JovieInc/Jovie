'use client';

import { useEffect, useRef } from 'react';

/** History state key marking the entry that guards the current sign-up step. */
export const ONBOARDING_STEP_GUARD_KEY = 'jovie.onboardingStepGuard';

export function isOnboardingStepGuardState(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as Record<string, unknown>)[ONBOARDING_STEP_GUARD_KEY] === true
  );
}

/** The guard entry keeps whatever state the router already kept there. */
function guardedStateOf(previous: unknown): Record<string, unknown> {
  return {
    ...((typeof previous === 'object' && previous !== null
      ? previous
      : {}) as Record<string, unknown>),
    [ONBOARDING_STEP_GUARD_KEY]: true,
  };
}

/**
 * The browser's Back mirrors the step's own way back while a step has one, so
 * it undoes one step of sign-up instead of dumping the visitor out of /start.
 * With no way back — the first step — the browser's Back still leaves. A
 * popstate that does not leave a guarded entry (in-app webviews fire them on
 * their own) changes nothing, so the guard never invents a step back.
 */
export function useOnboardingBrowserBack(back: (() => void) | null) {
  const backRef = useRef(back);
  /** The visitor is on the guarded entry right now. */
  const onGuardRef = useRef(false);

  useEffect(() => {
    backRef.current = back;
  });

  useEffect(() => {
    if (isOnboardingStepGuardState(globalThis.history.state)) {
      onGuardRef.current = true;
      return;
    }
    if (!back) return;
    onGuardRef.current = true;
    globalThis.history.pushState(guardedStateOf(globalThis.history.state), '');
  }, [back]);

  useEffect(() => {
    function onPopstate(event: PopStateEvent) {
      const wasGuarded = onGuardRef.current;
      onGuardRef.current = isOnboardingStepGuardState(event.state);
      // Forward onto the guarded entry, or a popstate from somewhere the
      // visitor reached without the guard, is the browser's own business.
      if (!wasGuarded || onGuardRef.current) return;
      const stepBack = backRef.current;
      if (!stepBack) return;
      stepBack();
      onGuardRef.current = true;
      globalThis.history.pushState(guardedStateOf(event.state), '');
    }
    globalThis.addEventListener('popstate', onPopstate);
    return () => globalThis.removeEventListener('popstate', onPopstate);
  }, []);
}
