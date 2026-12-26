import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { Approval } from './approval';
import { SwipeReview } from './SwipeReview';

const task: Approval = {
  kind: 'task',
  version: 1,
  name: 'Review North Window',
  id: '1',
  detail: 'Ready for January',
};
function setup(item: Approval = task) {
  const decide = vi.fn();
  const view = render(
    <SwipeReview item={item} disabled={false} onDecision={decide}>
      <button type='button'>Approve</button>
    </SwipeReview>
  );
  const target = screen.getByText('Approve');
  const drag = (x: number, end: number) => {
    fireEvent.touchStart(target, { touches: [{ clientX: x, clientY: 600 }] });
    fireEvent.touchMove(target, { touches: [{ clientX: end, clientY: 599 }] });
    fireEvent.touchEnd(target, {
      changedTouches: [{ clientX: end, clientY: 599 }],
    });
  };
  return { drag, decide, view };
}
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
describe('approval swipe', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.stubGlobal('innerWidth', 390);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it.each([
    ['approve', 288],
    ['reject', 64],
  ] as const)('waits four seconds to %s', (choice, end) => {
    const { drag, decide } = setup();
    drag(175, end);
    advance(3999);
    expect(decide).not.toHaveBeenCalled();
    advance(1);
    expect(decide).toHaveBeenCalledExactlyOnceWith(choice);
  });
  it('ignores a stray tap then lets Undo cancel without sending', () => {
    const { drag, decide } = setup();
    drag(130, 250);
    advance(499);
    fireEvent.click(screen.getByText('Undo'));
    advance(1);
    fireEvent.click(screen.getByText('Undo'));
    advance(4500);
    expect(decide).not.toHaveBeenCalled();
    expect(screen.queryByText('Undo')).toBeNull();
  });
  it('springs back short of threshold and leaves both browser edges alone', () => {
    const { drag, decide } = setup();
    drag(150, 237);
    drag(20, 230);
    drag(374, 119);
    advance(5000);
    expect(decide).not.toHaveBeenCalled();
  });
  it('cancels on navigation', () => {
    const { drag, decide, view } = setup();
    drag(143, 261);
    view.unmount();
    advance(4000);
    expect(decide).not.toHaveBeenCalled();
  });
  it('does not arm with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { drag, decide } = setup();
    drag(180, 300);
    advance(4000);
    expect(decide).not.toHaveBeenCalled();
  });
  it.each<Approval>([
    { ...task, kind: 'profile' },
    { ...task, kind: 'draft', sms: true, audience: '10 fans', revision: '1' },
    { ...task, kind: 'social_link', profileId: 'a' },
  ])('requires buttons for $kind', item => {
    const { drag, decide } = setup(item);
    drag(180, 300);
    advance(4000);
    expect(decide).not.toHaveBeenCalled();
  });
});

it('keeps an accessible decision button for touch users', async () => {
  const { view } = setup();
  await expectNoA11yViolations(view.container);
});
