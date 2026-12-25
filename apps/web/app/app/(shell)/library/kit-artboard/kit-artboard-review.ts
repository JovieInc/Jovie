import {
  framesInReadingOrder,
  type KitBoardFrame,
  type KitBoardState,
} from '@/lib/artboards/kit-board';

/**
 * Keep / pass review on the kit artboard (JOV-17677), same rule as Work
 * review: right keeps, left passes, by arrow key or by swipe.
 */

export type ReviewDecision = 'kept' | 'passed';

const SWIPE_MIN_PX = 64;

export function decisionForKey(key: string): ReviewDecision | null {
  if (key === 'ArrowRight') return 'kept';
  if (key === 'ArrowLeft') return 'passed';
  return null;
}

/** A horizontal swipe of at least 64px that is twice as wide as it is tall. */
export function decisionForSwipe(
  dx: number,
  dy: number
): ReviewDecision | null {
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 2 * Math.abs(dy))
    return null;
  return dx > 0 ? 'kept' : 'passed';
}

/** The next frame still waiting for a decision, in reading order, wrapping once. */
export function nextPendingFrame(
  state: KitBoardState,
  afterId: string | null
): KitBoardFrame | null {
  const ordered = framesInReadingOrder(state);
  const start = afterId ? ordered.findIndex(f => f.id === afterId) + 1 : 0;
  const rotated = [...ordered.slice(start), ...ordered.slice(0, start)];
  return (
    rotated.find(f => f.decision === 'pending' && f.id !== afterId) ?? null
  );
}

/** Normalized rect from two pointer points inside a frame box. */
export function rectFromDrag(
  box: { left: number; top: number; width: number; height: number },
  from: { x: number; y: number },
  to: { x: number; y: number }
) {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = clamp((Math.min(from.x, to.x) - box.left) / box.width);
  const y0 = clamp((Math.min(from.y, to.y) - box.top) / box.height);
  const x1 = clamp((Math.max(from.x, to.x) - box.left) / box.width);
  const y1 = clamp((Math.max(from.y, to.y) - box.top) / box.height);
  if (x1 - x0 < 0.02 || y1 - y0 < 0.02) return null;
  const round = (v: number) => Math.round(v * 10_000) / 10_000;
  const [rx0, ry0, rx1, ry1] = [round(x0), round(y0), round(x1), round(y1)];
  return { x: rx0, y: ry0, w: round(rx1 - rx0), h: round(ry1 - ry0) };
}
