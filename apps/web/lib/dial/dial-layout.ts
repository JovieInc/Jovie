/**
 * Geometry of the service reel. `distance` is signed items from center; the
 * centered row sits behind Stream Now, so its label fades as it docks.
 */

export const ROW_STEP_PX = 52;
export const OUTER_STEP_PX = 30;
export const WINDOW_RADIUS = 5;
/** Row hit height on-scale (`h-12` = 48). */
export const ROW_HIT_PX = 48;
/** Stream Now `top-20` / `min-h-13`. */
export const ACTION_TOP_PX = 80;
export const ACTION_HIT_PX = 52;
/** Reel `top` so row midlines match Stream Now. */
export const ROW_ORIGIN_TOP_PX =
  ACTION_TOP_PX + ACTION_HIT_PX / 2 - ROW_HIT_PX / 2;
/** 1px optical drop for brand marks (DESIGN.md). */
export const DIAL_ICON_OPTICAL_CLASS = 'translate-y-px';

/** Icon pinned to the row's left edge so the label can sit on the centre line. */
export const DIAL_ICON_PINNED_CLASS =
  'absolute inset-y-0 left-4 my-auto flex h-7 w-7 items-center [&_svg]:h-7 [&_svg]:w-7';

/** The selected service label is centred in its row (Pen: "center this"). */
export const DIAL_LABEL_CLASS = 'min-w-0 truncate px-14 text-center';

export interface RowLayout {
  readonly y: number;
  readonly scale: number;
  readonly opacity: number;
}

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/** Release reel: one row height for every slot (Pen z5Ykm adjacent centers). */
export const REEL_STEP_PX = 56;
/** Release reel neighbour opacity; rows fade, they never shrink. */
export const REEL_NEIGHBOR_OPACITY = 0.6;

/**
 * Release reel slot-wheel geometry: every row on the same stride at full size,
 * fading from the neighbour opacity to nothing by `fadeEdge` items out. On a
 * wrapping wheel the edge is the seam (half the reel), so a row never jumps
 * from the bottom to the top while it can still be seen.
 */
export function reelRowLayout(
  distance: number,
  docked = true,
  fadeEdge = 2
): RowLayout {
  const abs = Math.abs(distance);
  const edge = Math.max(1, fadeEdge);
  let opacity = 0;
  if (abs < 1) opacity = lerp(docked ? 0 : 1, REEL_NEIGHBOR_OPACITY, abs);
  else if (abs < edge) {
    opacity = lerp(REEL_NEIGHBOR_OPACITY, 0, (abs - 1) / (edge - 1));
  }
  return { y: distance * REEL_STEP_PX, scale: 1, opacity };
}

/** Fade edge for a release reel of `count` items (the seam when it wraps). */
export function reelFadeEdge(count: number, wrap: boolean): number {
  return wrap ? Math.min(2, count / 2) : 2;
}

/** A release reel wraps once there is something to put on both sides. */
export function reelWraps(count: number): boolean {
  return count >= 3;
}

export function rowLayout(
  distance: number,
  docked = true,
  releaseReel = false,
  fadeEdge = 2
): RowLayout {
  if (releaseReel) return reelRowLayout(distance, docked, fadeEdge);
  const abs = Math.abs(distance);
  const sign = distance < 0 ? -1 : 1;
  const y =
    abs <= 1
      ? abs * ROW_STEP_PX
      : ROW_STEP_PX + (Math.min(abs, 3) - 1) * OUTER_STEP_PX;
  let opacity = 0;
  if (abs < 1) opacity = lerp(docked ? 0 : 1, 0.78, abs);
  else if (abs < 2) opacity = lerp(0.78, 0.48, abs - 1);
  else if (abs < 3) opacity = lerp(0.48, 0, abs - 2);
  const scale = abs <= 1 ? 1 : lerp(1, 0.88, Math.min(abs - 1, 1));
  return { y: sign * y, scale, opacity };
}

export function rowIsTappable(distance: number): boolean {
  const abs = Math.abs(distance);
  return abs >= 0.5 && abs <= 1.6;
}

export const TAP_SLOP_PX = 6;
export const PAGE_STEP = 5;
export const MIN_HAPTIC_GAP_MS = 24;
export const MIN_PULSE_GAP_MS = 90;
export const TYPEAHEAD_RESET_MS = 700;
export const NO_HAPTIC = Symbol('no-haptic');
export const DIAL_HINT_SEEN_KEY = 'jovie:dial-hint-seen';

export function readHintSeen(): boolean {
  try {
    return globalThis.localStorage.getItem(DIAL_HINT_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeHintSeen(): void {
  try {
    globalThis.localStorage.setItem(DIAL_HINT_SEEN_KEY, '1');
  } catch {
    /* storage may be blocked */
  }
}

export interface DialGesture {
  readonly id: number;
  readonly startY: number;
  moved: boolean;
  readonly caught: boolean;
}

export function normalizeWheel(event: WheelEvent): number {
  if (event.deltaMode === 1) return event.deltaY * ROW_STEP_PX;
  if (event.deltaMode === 2) return event.deltaY * ROW_STEP_PX * 3;
  return event.deltaY;
}

export function isWheelNotch(event: WheelEvent): boolean {
  if (event.deltaMode === 1) return true;
  const magnitude = Math.abs(event.deltaY);
  return (
    Number.isInteger(event.deltaY) &&
    magnitude >= 100 &&
    (magnitude % 100 === 0 || magnitude % 120 === 0)
  );
}

export const dialBrowserScheduler = {
  now: () => performance.now(),
  request: (callback: (time: number) => void) =>
    requestAnimationFrame(callback),
  cancel: (handle: number) => cancelAnimationFrame(handle),
};
