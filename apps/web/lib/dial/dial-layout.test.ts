import { describe, expect, it } from 'vitest';
import {
  ACTION_HIT_PX,
  ACTION_TOP_PX,
  DIAL_ICON_OPTICAL_CLASS,
  OUTER_STEP_PX,
  REEL_NEIGHBOR_OPACITY,
  REEL_STEP_PX,
  ROW_HIT_PX,
  ROW_ORIGIN_TOP_PX,
  ROW_STEP_PX,
  reelFadeEdge,
  reelWraps,
  rowIsTappable,
  rowLayout,
  WINDOW_RADIUS,
} from './dial-layout';

describe('rowLayout', () => {
  it('puts the docked row at the center, hidden behind the button', () => {
    expect(rowLayout(0)).toEqual({ y: 0, scale: 1, opacity: 0 });
  });
  it('keeps the centered option visible in the separate picker', () => {
    expect(rowLayout(0, false)).toEqual({ y: 0, scale: 1, opacity: 1 });
    expect(rowLayout(1, false)).toEqual(rowLayout(1));
  });
});

describe('release reel slot wheel', () => {
  it('keeps every slot on one stride at full size and fades neighbours only', () => {
    for (const distance of [-3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 2, 3]) {
      const layout = rowLayout(distance, true, true);
      expect(layout.y).toBe(distance * REEL_STEP_PX);
      expect(layout.scale).toBe(1);
    }
    expect(REEL_STEP_PX).toBe(56);
    expect(rowLayout(0, true, true).opacity).toBe(0);
    expect(rowLayout(1, true, true).opacity).toBe(REEL_NEIGHBOR_OPACITY);
    expect(rowLayout(-1, true, true).opacity).toBe(REEL_NEIGHBOR_OPACITY);
    expect(rowLayout(2, true, true).opacity).toBe(0);
  });
  it('is invisible at the seam, so a wrapping row never pops', () => {
    for (const count of [3, 4, 5, 9]) {
      const edge = reelFadeEdge(count, reelWraps(count));
      expect(rowLayout(count / 2, true, true, edge).opacity).toBeLessThan(1e-9);
      expect(rowLayout(1, true, true, edge).opacity).toBe(
        REEL_NEIGHBOR_OPACITY
      );
    }
  });
  it('wraps from three services up', () => {
    expect(reelWraps(1)).toBe(false);
    expect(reelWraps(2)).toBe(false);
    expect(reelWraps(3)).toBe(true);
    expect(reelWraps(9)).toBe(true);
  });
  it('places adjacent rows one step away at the resting opacity', () => {
    expect(rowLayout(1)).toEqual({ y: ROW_STEP_PX, scale: 1, opacity: 0.78 });
    expect(rowLayout(-1)).toEqual({
      y: -ROW_STEP_PX,
      scale: 1,
      opacity: 0.78,
    });
  });
  it('compresses and dims the outer rows', () => {
    const outer = rowLayout(2);
    expect(outer.y).toBe(ROW_STEP_PX + OUTER_STEP_PX);
    expect(outer.opacity).toBeCloseTo(0.48, 12);
    expect(outer.scale).toBeCloseTo(0.88, 12);
    expect(rowLayout(-2).y).toBe(-outer.y);
  });
  it('fades rows out by the third step and stops moving them', () => {
    expect(rowLayout(3).opacity).toBe(0);
    expect(rowLayout(4).opacity).toBe(0);
    expect(rowLayout(4).y).toBe(rowLayout(3).y);
    expect(WINDOW_RADIUS).toBeGreaterThanOrEqual(4);
  });
  it('is continuous through the breakpoints', () => {
    for (const edge of [1, 2, 3]) {
      const below = rowLayout(edge - 1e-9);
      const above = rowLayout(edge + 1e-9);
      expect(Math.abs(below.y - above.y)).toBeLessThan(1e-4);
      expect(Math.abs(below.opacity - above.opacity)).toBeLessThan(1e-6);
      expect(Math.abs(below.scale - above.scale)).toBeLessThan(1e-6);
    }
  });
  it('interpolates between the center and the first step', () => {
    const half = rowLayout(0.5);
    expect(half.y).toBe(ROW_STEP_PX / 2);
    expect(half.opacity).toBeCloseTo(0.39, 12);
    expect(rowLayout(1.5).opacity).toBeCloseTo(0.63, 12);
    expect(rowLayout(2.5).opacity).toBeCloseTo(0.24, 12);
  });
  it('aligns reel midlines to Stream Now with on-scale hits', () => {
    expect(ROW_HIT_PX).toBe(48);
    expect(DIAL_ICON_OPTICAL_CLASS).toBe('translate-y-px');
    const mid = ROW_ORIGIN_TOP_PX + ROW_HIT_PX / 2;
    expect(mid).toBe(ACTION_TOP_PX + ACTION_HIT_PX / 2);
    expect(ACTION_TOP_PX - (mid - ROW_STEP_PX + ROW_HIT_PX / 2)).toBe(
      mid + ROW_STEP_PX - ROW_HIT_PX / 2 - (ACTION_TOP_PX + ACTION_HIT_PX)
    );
  });
});

describe('rowIsTappable', () => {
  it('excludes the docked row and the compressed outer rows', () => {
    expect(rowIsTappable(0)).toBe(false);
    expect(rowIsTappable(0.49)).toBe(false);
    expect(rowIsTappable(0.5)).toBe(true);
    expect(rowIsTappable(-1)).toBe(true);
    expect(rowIsTappable(1.6)).toBe(true);
    expect(rowIsTappable(1.61)).toBe(false);
    expect(rowIsTappable(-2)).toBe(false);
  });
});
