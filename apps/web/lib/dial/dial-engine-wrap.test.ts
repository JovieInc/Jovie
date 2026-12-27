import { describe, expect, it } from 'vitest';
import {
  DialEngine,
  type DialScheduler,
  wrapDistance,
  wrapIndex,
} from './dial-engine';
import { dialKeySlot } from './dial-keyboard';

const still: DialScheduler = {
  now: () => 0,
  request: () => 1,
  cancel: () => undefined,
};

function wheel(count: number, position = 0) {
  const rests: number[] = [];
  const engine = new DialEngine({
    count,
    position,
    wrap: true,
    reducedMotion: true,
    scheduler: still,
    onFrame: () => undefined,
    onIndexChange: () => undefined,
    onRest: index => rests.push(index),
  });
  return { engine, rests };
}

describe('wrapIndex / wrapDistance', () => {
  it('folds any slot into the reel', () => {
    expect(wrapIndex(-1, 3)).toBe(2);
    expect(wrapIndex(3, 3)).toBe(0);
    expect(wrapIndex(-10, 9)).toBe(8);
  });
  it('measures the short way round', () => {
    expect(wrapDistance(2, 0, 3)).toBe(-1);
    expect(wrapDistance(1, 0, 3)).toBe(1);
    expect(wrapDistance(0, 8, 9)).toBe(1);
    expect(wrapDistance(8, 0, 9)).toBe(-1);
    expect(wrapDistance(4, 0, 9)).toBe(4);
    expect(wrapDistance(5, 0, 9)).toBe(-4);
  });
});

describe('DialEngine wrap', () => {
  it('steps past the last item onto the first, and before the first onto the last', () => {
    const { engine, rests } = wheel(3);
    engine.moveTo(engine.targetSlot - 1);
    expect(engine.index).toBe(2);
    engine.moveTo(engine.targetSlot + 1);
    engine.moveTo(engine.targetSlot + 1);
    expect(engine.index).toBe(1);
    expect(rests).toEqual([2, 0, 1]);
  });
  it('takes the short way to an item and folds back at rest', () => {
    const { engine } = wheel(9, 0);
    expect(engine.slotFor(8)).toBe(-1);
    engine.moveTo(engine.slotFor(8));
    expect(engine.index).toBe(8);
    expect(engine.currentPosition).toBe(8);
  });
  it('drags through the seam without edge resistance', () => {
    const { engine, rests } = wheel(5);
    engine.grab(0);
    engine.drag(-2.2, 10);
    expect(engine.currentPosition).toBeCloseTo(-2.2, 9);
    engine.release(500);
    expect(rests.at(-1)).toBe(3);
  });
});

describe('dialKeySlot on a wheel', () => {
  const labels = ['Spotify', 'Apple Music', 'Deezer', 'TIDAL', 'SoundCloud'];
  const typeahead = () => ({ text: '', at: 0 });
  it('steps down from the last item onto the first', () => {
    const { engine } = wheel(5, 4);
    const slot = dialKeySlot('ArrowDown', 0, engine, labels, true, typeahead());
    expect(slot).toBe(5);
    engine.moveTo(slot ?? 0);
    expect(engine.index).toBe(0);
  });
  it('pages by less than a full turn and goes the short way Home and End', () => {
    const { engine } = wheel(5, 0);
    expect(dialKeySlot('PageDown', 0, engine, labels, true, typeahead())).toBe(
      4
    );
    expect(dialKeySlot('End', 0, engine, labels, true, typeahead())).toBe(-1);
    expect(dialKeySlot('Home', 0, engine, labels, true, typeahead())).toBe(0);
  });
  it('types ahead to the nearest matching slot and ignores other keys', () => {
    const { engine } = wheel(5, 0);
    expect(dialKeySlot('s', 0, engine, labels, true, typeahead())).toBe(-1);
    expect(dialKeySlot('x', 0, engine, labels, true, typeahead())).toBeNull();
    expect(dialKeySlot('Tab', 0, engine, labels, true, typeahead())).toBeNull();
  });
});
