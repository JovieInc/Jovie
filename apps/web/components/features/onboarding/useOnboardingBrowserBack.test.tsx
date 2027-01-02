import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isOnboardingStepGuardState,
  ONBOARDING_STEP_GUARD_KEY,
  useOnboardingBrowserBack,
} from './useOnboardingBrowserBack';

/** The state of the entry a guarded step pushes in front of the visitor's past. */
function guardedState(previous: unknown = null) {
  return { ...(previous as object | null), [ONBOARDING_STEP_GUARD_KEY]: true };
}

function popstate(state: unknown) {
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  });
}

describe('useOnboardingBrowserBack', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/start');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/start');
  });

  it('arms one guard entry when a step can go back, and never stacks another', () => {
    const back = vi.fn();
    const before = window.history.length;
    const { rerender } = renderHook(
      ({ back }) => useOnboardingBrowserBack(back),
      {
        initialProps: { back: back as (() => void) | null },
      }
    );

    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
    expect(window.history.length).toBe(before + 1);

    // Moving forward inside sign-up re-registers the step's way back.
    rerender({ back: () => {} });
    expect(window.history.length).toBe(before + 1);
  });

  it('goes one step back on the browser Back instead of leaving sign-up, and arms again', () => {
    const back = vi.fn();
    renderHook(() => useOnboardingBrowserBack(back));

    popstate(null);
    expect(back).toHaveBeenCalledTimes(1);
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
  });

  it('keeps stepping back across repeated browser Backs', () => {
    const back = vi.fn();
    renderHook(() => useOnboardingBrowserBack(back));

    popstate(null);
    popstate(null);
    expect(back).toHaveBeenCalledTimes(2);
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
  });

  it('still leaves on the browser Back from the first step', () => {
    const back = vi.fn();
    const before = window.history.length;
    renderHook(() => useOnboardingBrowserBack(null));

    popstate(null);
    expect(back).not.toHaveBeenCalled();
    expect(window.history.length).toBe(before);
  });

  it('ignores a forward move back onto the guarded entry', () => {
    const back = vi.fn();
    renderHook(() => useOnboardingBrowserBack(back));
    const guard = window.history.state;

    popstate(guard);
    expect(back).not.toHaveBeenCalled();
  });

  it('keeps the router’s own history state and ignores a stray in-app popstate', () => {
    const back = vi.fn();
    const routerTree = { next: 'router-tree' };
    window.history.replaceState(routerTree, '', '/start');
    renderHook(() => useOnboardingBrowserBack(back));

    // The guard carries the router's own state, so a webview's stray popstate
    // on the guarded entry itself changes nothing.
    expect(window.history.state).toStrictEqual(guardedState(routerTree));
    popstate(guardedState(routerTree));
    expect(back).not.toHaveBeenCalled();

    // A real traversal off the guarded entry steps back once and re-arms,
    // still carrying the router's state.
    popstate(routerTree);
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.history.state).toStrictEqual(guardedState(routerTree));
  });

  it('a refresh keeps the guard working without adding an entry', () => {
    const back = vi.fn();
    const first = renderHook(() => useOnboardingBrowserBack(back));
    const afterArming = window.history.length;
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
    first.unmount();

    // The reload lands on the same guarded entry; the app restores the step.
    renderHook(() => useOnboardingBrowserBack(back));
    expect(window.history.length).toBe(afterArming);
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);

    popstate(null);
    expect(back).toHaveBeenCalledTimes(1);
  });
});
