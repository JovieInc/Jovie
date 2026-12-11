import { expect, it, vi } from 'vitest';
import { DialEngine } from './dial-engine';

it('lets a discrete keyboard selection stop momentum and settle immediately', () => {
  const cancel = vi.fn();
  const onRest = vi.fn();
  const engine = new DialEngine({
    count: 10,
    position: 0,
    scheduler: { now: () => 0, request: () => 1, cancel },
    onFrame: vi.fn(),
    onIndexChange: vi.fn(),
    onRest,
  });
  engine.moveTo(7);
  engine.moveTo(2, undefined, true);
  expect(engine.currentPosition).toBe(2);
  expect(engine.currentState).toBe('idle');
  expect(cancel).toHaveBeenCalledExactlyOnceWith(1);
  expect(onRest).toHaveBeenCalledExactlyOnceWith(2);
});
