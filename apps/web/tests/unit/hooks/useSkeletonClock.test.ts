import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSkeletonClock } from '@/lib/hooks/useSkeletonClock';

const light = () => ({ animationName: 'skeleton-light', startTime: 840 });
const started = (animationName: string) =>
  Object.assign(new Event('animationstart', { bubbles: true }), {
    animationName,
  });

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'getAnimations');
  document.body.replaceChildren();
});

it('puts early and late loading blocks on one clock and leaves the rest', () => {
  const early = light();
  const other = { animationName: 'fade', startTime: 840 };
  Object.assign(document, { getAnimations: () => [early, other] });
  const { unmount } = renderHook(() => useSkeletonClock());
  expect(early.startTime).toBe(0);
  expect(other.startTime).toBe(840);

  const late = light();
  const block = document.body.appendChild(document.createElement('div'));
  Object.assign(block, { getAnimations: () => [late, other] });
  block.dispatchEvent(started('fade'));
  expect(late.startTime).toBe(840);
  block.dispatchEvent(started('skeleton-light'));
  expect(late.startTime).toBe(0);
  expect(other.startTime).toBe(840);

  unmount();
  late.startTime = 840;
  block.dispatchEvent(started('skeleton-light'));
  expect(late.startTime).toBe(840);
});

it('does nothing where the browser has no animation clock', () => {
  expect(() => renderHook(() => useSkeletonClock())).not.toThrow();
});
