import { describe, expect, it } from 'vitest';
import {
  canAttend,
  claimAttend,
  floatingComposerHref,
  hasPageComposerRoute,
  O_GESTURE_BUDGET_MS,
  resetGestureBudget,
  shouldCompactOnPlay,
} from './floating-composer';

describe('hasPageComposerRoute', () => {
  it.each([
    '/app/chat',
    '/app/chat/abc123',
    '/app/chat/',
    '/app/ov',
    '/app/ov/',
    '/app/ov/chat',
    '/app/ov/chat?x=1',
  ])('%s mounts a page composer', path => {
    expect(hasPageComposerRoute(path)).toBe(true);
  });

  it.each([
    '/app/library',
    '/app/library/track-1',
    '/app/ov/ops',
    '/app/ov/chat-playground',
    '/app/chats',
    '/app/dashboard',
    '',
    null,
  ])('%s has none, so the floating composer may open', path => {
    expect(hasPageComposerRoute(path)).toBe(false);
  });
});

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
