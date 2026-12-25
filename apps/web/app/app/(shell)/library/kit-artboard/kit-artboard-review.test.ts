import { describe, expect, it } from 'vitest';
import type { KitBoardState } from '@/lib/artboards/kit-board';
import {
  decisionForKey,
  decisionForSwipe,
  nextPendingFrame,
  rectFromDrag,
} from './kit-artboard-review';

const frame = (
  id: string,
  col: number,
  row: number,
  decision: 'pending' | 'kept' | 'passed'
) => ({
  id,
  cell: { col, row },
  decision,
  regions: [],
  shot: {
    keptShotId: null,
    assetVersionId: '11111111-1111-4111-8111-111111111111',
    url: 'https://blob.example.test/a.png',
    width: 10,
    height: 10,
  },
});

describe('kit artboard review', () => {
  it('keeps on right and passes on left, by key or swipe', () => {
    expect(decisionForKey('ArrowRight')).toBe('kept');
    expect(decisionForKey('ArrowLeft')).toBe('passed');
    expect(decisionForKey('ArrowUp')).toBeNull();
    expect(decisionForSwipe(80, 10)).toBe('kept');
    expect(decisionForSwipe(-80, 10)).toBe('passed');
    expect(decisionForSwipe(40, 0)).toBeNull();
    expect(decisionForSwipe(80, 60)).toBeNull();
  });

  it('walks to the next pending frame in reading order and wraps', () => {
    const state: KitBoardState = {
      columns: 4,
      frames: [
        frame('c', 0, 1, 'pending'),
        frame('a', 0, 0, 'kept'),
        frame('b', 1, 0, 'pending'),
      ],
    };
    expect(nextPendingFrame(state, null)?.id).toBe('b');
    expect(nextPendingFrame(state, 'b')?.id).toBe('c');
    expect(nextPendingFrame(state, 'c')?.id).toBe('b');
  });

  it('turns a drag into a normalized region and ignores taps', () => {
    const box = { left: 100, top: 100, width: 200, height: 400 };
    expect(rectFromDrag(box, { x: 150, y: 200 }, { x: 250, y: 300 })).toEqual({
      x: 0.25,
      y: 0.25,
      w: 0.5,
      h: 0.25,
    });
    expect(rectFromDrag(box, { x: 250, y: 300 }, { x: 150, y: 200 })).toEqual({
      x: 0.25,
      y: 0.25,
      w: 0.5,
      h: 0.25,
    });
    expect(
      rectFromDrag(box, { x: 150, y: 200 }, { x: 151, y: 201 })
    ).toBeNull();
    const clamped = rectFromDrag(box, { x: 0, y: 0 }, { x: 999, y: 999 });
    expect(clamped).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});
