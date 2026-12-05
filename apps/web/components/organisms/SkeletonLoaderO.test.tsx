import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  SKELETON_O_DELAY_MS,
  SKELETON_O_SIZE_PX,
  SKELETON_O_TURNS_MS,
  SkeletonLoaderO,
} from './SkeletonLoaderO';

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const root = () => document.querySelector('[data-skeleton-o]') as HTMLElement;
const state = () =>
  document.querySelector('[data-jo-state]')?.getAttribute('data-jo-state');

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SkeletonLoaderO', () => {
  it('uses the plan numbers: 16 px, 400 ms delay, three 1.25 s turns', () => {
    expect(SKELETON_O_SIZE_PX).toBe(16);
    expect(SKELETON_O_DELAY_MS).toBe(400);
    expect(SKELETON_O_TURNS_MS).toBe(3750);
  });

  it('holds its box from the first frame but shows nothing before 400 ms', () => {
    render(<SkeletonLoaderO />);
    expect(root()).toHaveAttribute('data-state', 'hidden');
    expect(root().querySelector('svg')).toHaveAttribute('height', '16');
    advance(SKELETON_O_DELAY_MS - 1);
    expect(root()).toHaveAttribute('data-state', 'hidden');
    advance(1);
    expect(root()).toHaveAttribute('data-state', 'visible');
    expect(state()).toBe('loading');
  });

  it('a load that finishes inside 400 ms never turns it on', () => {
    const view = render(<SkeletonLoaderO />);
    advance(SKELETON_O_DELAY_MS - 1);
    view.unmount();
    advance(10_000);
    expect(document.querySelector('[data-skeleton-o]')).toBeNull();
  });

  it('stops by 3.75 s after it appears, holds still and says "Still loading"', () => {
    render(<SkeletonLoaderO />);
    advance(SKELETON_O_DELAY_MS);
    expect(screen.getByText('Still loading')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(root()).toHaveAttribute('data-still', 'false');
    advance(SKELETON_O_TURNS_MS - 1);
    expect(state()).toBe('loading');
    advance(1);
    expect(state()).toBe('idle');
    expect(root()).toHaveAttribute('data-still', 'true');
    expect(screen.getByText('Still loading')).not.toHaveAttribute(
      'aria-hidden'
    );
    expect(screen.getByText('Still loading')).toHaveClass(
      'text-tertiary-token'
    );
    // And nothing wakes it again.
    advance(60_000);
    expect(state()).toBe('idle');
  });

  it('shows at most one loader O on screen', () => {
    render(
      <>
        <SkeletonLoaderO />
        <SkeletonLoaderO />
      </>
    );
    advance(SKELETON_O_DELAY_MS);
    expect(document.querySelectorAll('[data-skeleton-o]')).toHaveLength(1);
  });

  it('passes the slot on once the first one unmounts', () => {
    const view = render(<SkeletonLoaderO />);
    view.unmount();
    render(<SkeletonLoaderO />);
    expect(document.querySelectorAll('[data-skeleton-o]')).toHaveLength(1);
  });

  it('is decorative: aria-hidden mark, no live region of its own', async () => {
    const { container } = render(<SkeletonLoaderO />);
    advance(SKELETON_O_DELAY_MS);
    advance(SKELETON_O_TURNS_MS);
    expect(container.querySelector('[role="status"],output')).toBeNull();
    expect(root().querySelector('[aria-hidden="true"]')).not.toBeNull();
    vi.useRealTimers();
    await expectNoA11yViolations(container);
  });

  it('fades by opacity only on the motion tokens, with a reduced-motion drop', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(__dirname, 'SkeletonLoaderO.css'), 'utf8');
    const props = [...css.matchAll(/^\s+([a-z-]+):/gm)].map(m => m[1]);
    expect(props).not.toContain('transform');
    expect(props).not.toContain('animation');
    expect(css).toContain('var(--duration-slow)');
    expect(css).not.toMatch(/\b\d+m?s\b/);
    expect(css).toContain('prefers-reduced-motion');
  });

  it('is idle: no ambient listener, and nothing new after the cap', () => {
    const doc = vi.spyOn(document, 'addEventListener');
    const win = vi.spyOn(window, 'addEventListener');
    render(<SkeletonLoaderO />);
    advance(SKELETON_O_DELAY_MS);
    advance(SKELETON_O_TURNS_MS);
    advance(30_000);
    const ambient = [...doc.mock.calls, ...win.mock.calls]
      .map(call => call[0])
      .filter(type => /pointermove|mousemove|blur|focus/.test(String(type)));
    expect(ambient).toEqual([]);
    expect(state()).toBe('idle');
  });
});
