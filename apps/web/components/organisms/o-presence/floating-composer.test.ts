import { describe, expect, it } from 'vitest';
import {
  canAttend,
  claimAttend,
  claimGesture,
  floatingComposerHref,
  O_GESTURE_BUDGET_MS,
  resetGestureBudget,
  shouldCompactOnPlay,
} from './floating-composer';

describe('floatingComposerHref', () => {
  it('sends the trimmed message to the main chat page', () => {
    expect(floatingComposerHref('/app/chat', '  hi there & you ')).toBe(
      '/app/chat?q=hi%20there%20%26%20you'
    );
  });
  it('goes to plain chat when there is nothing to send', () => {
    expect(floatingComposerHref('/app/ov/chat', '   ')).toBe('/app/ov/chat');
  });
});

describe('shouldCompactOnPlay', () => {
  it('compacts only when empty and unfocused', () => {
    expect(shouldCompactOnPlay({ draft: '', focusInside: false })).toBe(true);
    expect(shouldCompactOnPlay({ draft: ' ', focusInside: false })).toBe(true);
    expect(shouldCompactOnPlay({ draft: 'hello', focusInside: false })).toBe(
      false
    );
    expect(shouldCompactOnPlay({ draft: '', focusInside: true })).toBe(false);
  });
});

describe('canAttend', () => {
  const base = {
    origin: 'pointer',
    now: 10_000,
    lastGestureAt: 0,
    editableFocused: false,
  } as const;
  it('plays for a pointer open', () => {
    expect(canAttend(base)).toBe(true);
  });
  it('never plays from the keyboard', () => {
    expect(canAttend({ ...base, origin: 'keyboard' })).toBe(false);
  });
  it('never plays while a text field has focus', () => {
    expect(canAttend({ ...base, editableFocused: true })).toBe(false);
  });
  it('is rate-limited to one per budget', () => {
    expect(
      canAttend({
        ...base,
        now: 1000 + O_GESTURE_BUDGET_MS - 1,
        lastGestureAt: 1000,
      })
    ).toBe(false);
    expect(
      canAttend({
        ...base,
        now: 1000 + O_GESTURE_BUDGET_MS,
        lastGestureAt: 1000,
      })
    ).toBe(true);
  });
});

describe('claimAttend', () => {
  it('spends the budget: a second pointer open inside 2 s does not lean', () => {
    resetGestureBudget();
    const open = { origin: 'pointer', editableFocused: false } as const;
    expect(claimAttend({ ...open, now: 5000 })).toBe(true);
    expect(claimAttend({ ...open, now: 5000 + O_GESTURE_BUDGET_MS - 1 })).toBe(
      false
    );
    expect(claimAttend({ ...open, now: 5000 + O_GESTURE_BUDGET_MS })).toBe(
      true
    );
  });
});

describe('the shared gesture budget (Settle, Attend, Breath)', () => {
  const event = { origin: 'event' as const, editableFocused: false };

  it('spends one budget across every gesture kind', () => {
    resetGestureBudget();
    expect(claimGesture({ ...event, kind: 'settle', now: 10_000 })).toBe(true);
    expect(
      claimAttend({ origin: 'pointer', now: 10_500, editableFocused: false })
    ).toBe(false);
    expect(
      claimGesture({
        ...event,
        kind: 'breath',
        now: 10_000 + O_GESTURE_BUDGET_MS - 1,
      })
    ).toBe(false);
    expect(
      claimGesture({
        ...event,
        kind: 'breath',
        now: 10_000 + O_GESTURE_BUDGET_MS,
      })
    ).toBe(true);
  });

  it('never plays from the keyboard', () => {
    resetGestureBudget();
    expect(
      claimGesture({ ...event, kind: 'settle', origin: 'keyboard', now: 1e6 })
    ).toBe(false);
  });

  it('holds Settle while a text field has focus, but lets Breath through', () => {
    resetGestureBudget();
    const typing = { ...event, editableFocused: true, now: 1e6 };
    expect(claimGesture({ ...typing, kind: 'settle' })).toBe(false);
    expect(claimGesture({ ...typing, kind: 'breath' })).toBe(true);
  });

  it('plays nothing during a move or a flip, and spends nothing', () => {
    resetGestureBudget();
    expect(
      claimGesture({ ...event, kind: 'settle', now: 1e6, moving: true })
    ).toBe(false);
    expect(claimGesture({ ...event, kind: 'settle', now: 1e6 })).toBe(true);
  });

  it('plays nothing under reduced motion, and spends nothing', () => {
    resetGestureBudget();
    expect(
      claimGesture({ ...event, kind: 'breath', now: 1e6, reducedMotion: true })
    ).toBe(false);
    expect(claimGesture({ ...event, kind: 'breath', now: 1e6 })).toBe(true);
  });
});
