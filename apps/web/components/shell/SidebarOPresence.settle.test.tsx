import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGestureBudget } from '@/components/organisms/o-presence/floating-composer';
import { SidebarOPresence } from './SidebarOPresence';
import {
  SIDEBAR_O_UPDATE_MIN_MS,
  SIDEBAR_O_UPDATE_REVEAL_MS,
} from './sidebar-o-timings';

vi.mock('next/link', () => ({
  default: ({
    prefetch: _prefetch,
    ...props
  }: React.ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props} />,
}));

afterEach(() => {
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

/**
 * jsdom has no AnimationEvent, so React listens for the webkit-prefixed name;
 * send both with the one field the handlers read.
 */
function endAnimation(target: Element, animationName: string) {
  for (const type of ['animationend', 'webkitAnimationEnd']) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: animationName });
    act(() => void target.dispatchEvent(event));
  }
}

describe('Settle: the little spin when a real update lands', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetGestureBudget();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const glyph = () => document.querySelector('.sidebar-o-glyph');
  const update = (id: number) => ({ id, label: `Change ${id}` });

  it('settles once, as the update shows, and is over inside a second', () => {
    const view = render(<SidebarOPresence update={null} />);
    view.rerender(<SidebarOPresence update={update(1)} />);
    expect(glyph()).not.toHaveAttribute('data-settling');
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    expect(glyph()).toHaveAttribute('data-settling', 'true');
    advance(1000);
    expect(glyph()).not.toHaveAttribute('data-settling');
  });

  it('clears when its last keyframe ends', () => {
    const view = render(<SidebarOPresence update={null} />);
    view.rerender(<SidebarOPresence update={update(1)} />);
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    endAnimation(glyph() as Element, 'sidebar-o-settle-out');
    expect(glyph()).not.toHaveAttribute('data-settling');
  });

  it('spends the 2 s budget: a second update right behind it stays still', () => {
    const view = render(<SidebarOPresence update={null} />);
    view.rerender(<SidebarOPresence update={update(1)} />);
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    advance(1000);
    view.rerender(<SidebarOPresence update={update(2)} />);
    advance(SIDEBAR_O_UPDATE_MIN_MS);
    expect(glyph()).not.toHaveAttribute('data-settling');
  });

  it('holds while a text field has focus', () => {
    const field = document.createElement('textarea');
    document.body.append(field);
    field.focus();
    const view = render(<SidebarOPresence update={null} />);
    view.rerender(<SidebarOPresence update={update(1)} />);
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    expect(glyph()).not.toHaveAttribute('data-settling');
    field.remove();
  });

  it('does not settle while the O is inert (a move is in flight) or playing', () => {
    const view = render(<SidebarOPresence update={null} inert />);
    view.rerender(<SidebarOPresence update={update(1)} inert />);
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    expect(glyph()).not.toHaveAttribute('data-settling');
    expect(document.querySelector('[data-settling]')).toBeNull();
  });

  it('plays nothing under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      query =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const view = render(<SidebarOPresence update={null} />);
    view.rerender(<SidebarOPresence update={update(1)} />);
    advance(SIDEBAR_O_UPDATE_REVEAL_MS);
    expect(glyph()).not.toHaveAttribute('data-settling');
  });

  it('turns 2 degrees back, overshoots 2 degrees, rests: rotate only, on tokens', () => {
    const css = readFileSync(join(__dirname, 'SidebarOPresence.css'), 'utf8');
    const rule = css.slice(css.indexOf('[data-settling'));
    expect(rule).toContain('var(--duration-instant)');
    expect(rule).toContain('var(--duration-cinematic)');
    expect(rule).toContain('var(--ease-cinematic)');
    expect(rule).toContain('var(--duration-slower)');
    expect(rule).not.toMatch(/\b\d+m?s\b/);
    const frames = css
      .split('@keyframes')
      .filter(block => block.trimStart().startsWith('sidebar-o-settle'))
      .join('\n')
      .split('@media')[0];
    expect(frames).toMatch(/rotate\(-2deg\)/);
    expect(frames).toMatch(/rotate\(2deg\)/);
    expect(frames).not.toMatch(/translate|scale|opacity|filter/);
    expect(css).toMatch(
      /prefers-reduced-motion[\s\S]*\[data-settling[\s\S]*animation: none/
    );
  });

  it('is idle for 30 s with no input and no event: nothing animates, no ambient listener', () => {
    const doc = vi.spyOn(document, 'addEventListener');
    const win = vi.spyOn(window, 'addEventListener');
    render(<SidebarOPresence />);
    advance(30_000);
    expect(
      document.querySelector(
        '[data-settling],[data-attending],[data-breathing],[data-updating]'
      )
    ).toBeNull();
    const ambient = [...doc.mock.calls, ...win.mock.calls]
      .map(call => call[0])
      .filter(type => /pointermove|mousemove|blur|focus/.test(String(type)));
    expect(ambient).toEqual([]);
  });
});
