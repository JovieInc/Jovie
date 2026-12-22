/** Pure rectangle and image-placement geometry for the layout planner. */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A box in source-image fractions, 0-1. */
export interface FractionBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.width, b.x + b.width) - x;
  const h = Math.min(a.y + a.height, b.y + b.height) - y;
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
}

export function area(rect: Rect | null): number {
  return rect ? rect.width * rect.height : 0;
}

export function pad(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

export function roundRect(rect: Rect): Rect {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  return {
    x,
    y,
    width: Math.round(rect.x + rect.width) - x,
    height: Math.round(rect.y + rect.height) - y,
  };
}

export function coverScale(source: Size, target: Size): number {
  return Math.max(target.width / source.width, target.height / source.height);
}

/** The scaled source image, positioned in canvas pixels. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/**
 * Centre `focus` in `target` along each axis; an image larger than the
 * target is clamped so it still fills it, a smaller one is centred.
 */
export function focusPlacement(
  source: Size,
  target: Rect,
  scale: number,
  focus: Point
): Placement {
  const axis = (start: number, span: number, size: number, f: number) =>
    size >= span
      ? start + clamp(span / 2 - f * size, span - size, 0)
      : start + (span - size) / 2;
  return {
    x: axis(target.x, target.width, source.width * scale, focus.x),
    y: axis(target.y, target.height, source.height * scale, focus.y),
    scale,
  };
}

export function transform(box: FractionBox, source: Size, p: Placement): Rect {
  return {
    x: p.x + box.x * source.width * p.scale,
    y: p.y + box.y * source.height * p.scale,
    width: box.width * source.width * p.scale,
    height: box.height * source.height * p.scale,
  };
}

export interface Drawn {
  readonly hero: Rect;
  readonly crop: Rect;
}

export function drawn(source: Size, target: Rect, p: Placement): Drawn | null {
  const image = {
    x: p.x,
    y: p.y,
    width: source.width * p.scale,
    height: source.height * p.scale,
  };
  const visible = intersect(image, target);
  if (!visible) return null;
  const hero = roundRect(visible);
  const width = clamp(Math.round(hero.width / p.scale), 1, source.width);
  const height = clamp(Math.round(hero.height / p.scale), 1, source.height);
  return {
    hero,
    crop: {
      x: clamp(Math.round((hero.x - p.x) / p.scale), 0, source.width - width),
      y: clamp(Math.round((hero.y - p.y) / p.scale), 0, source.height - height),
      width,
      height,
    },
  };
}

/** Share of the transformed person box that lands inside the drawn hero. */
export function visibleShare(subject: Rect, hero: Rect): number {
  const total = area(subject);
  return total > 0 ? area(intersect(subject, hero)) / total : 0;
}
