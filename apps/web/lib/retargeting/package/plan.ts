import type { RetargetingLayout, RetargetingLayoutKey } from '../layouts';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Subject (face or main subject) box in source-image fractions, 0-1. */
export interface SubjectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type CopyBand = 'top' | 'bottom' | 'left' | 'right';

/**
 * `overlay`: copy sits on the hero inside a band that clears the subject.
 * `panel`: no crop clears the subject, so copy moves onto a solid brand panel
 * and the hero fills the rest of the canvas. Either way text never touches
 * the subject.
 */
export type CopyMode = 'overlay' | 'panel';

export interface RetargetingLayoutPlan {
  readonly key: RetargetingLayoutKey;
  readonly width: number;
  readonly height: number;
  readonly mode: CopyMode;
  readonly band: CopyBand;
  /** Platform-safe area: no copy outside it. */
  readonly safe: Rect;
  /** Where the copy block is laid out, inside `safe`. */
  readonly copy: Rect;
  /** Darkened (overlay) or solid (panel) area behind the copy. */
  readonly backdrop: Rect;
  /** Canvas area the hero is drawn into. */
  readonly hero: Rect;
  /** Source-pixel region of the hero drawn into `hero`. */
  readonly crop: Rect;
  /** Subject in canvas pixels after cropping, or null when unknown. */
  readonly subject: Rect | null;
}

interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * Safe zones as canvas fractions. Stories reserve the top for the account
 * header and the bottom for the reply bar and CTA sticker.
 */
const SAFE_INSETS: Readonly<Record<RetargetingLayoutKey, Insets>> = {
  square: { top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 },
  portrait: { top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 },
  story: { top: 0.14, right: 0.06, bottom: 0.2, left: 0.06 },
  landscape: { top: 0.08, right: 0.05, bottom: 0.08, left: 0.05 },
};

/** Copy band depth as a fraction of the safe area along the stacking axis. */
const BAND_DEPTH: Readonly<Record<RetargetingLayoutKey, number>> = {
  square: 0.42,
  portrait: 0.38,
  story: 0.34,
  landscape: 0.48,
};

/** Least share of the subject that must stay on canvas for an overlay crop. */
const MIN_SUBJECT_VISIBLE = 0.95;

export function safeArea(layout: RetargetingLayout): Rect {
  const inset = SAFE_INSETS[layout.key];
  const x = Math.round(layout.width * inset.left);
  const y = Math.round(layout.height * inset.top);
  return {
    x,
    y,
    width: Math.round(layout.width * (1 - inset.right)) - x,
    height: Math.round(layout.height * (1 - inset.bottom)) - y,
  };
}

export function candidateBands(layout: RetargetingLayout): readonly CopyBand[] {
  return layout.width > layout.height ? ['left', 'right'] : ['bottom', 'top'];
}

export function bandRect(layout: RetargetingLayout, band: CopyBand): Rect {
  const safe = safeArea(layout);
  const depth = BAND_DEPTH[layout.key];
  if (band === 'top' || band === 'bottom') {
    const height = Math.round(safe.height * depth);
    const y = band === 'top' ? safe.y : safe.y + safe.height - height;
    return { x: safe.x, y, width: safe.width, height };
  }
  const width = Math.round(safe.width * depth);
  const x = band === 'left' ? safe.x : safe.x + safe.width - width;
  return { x, y: safe.y, width, height: safe.height };
}

/** Backdrop runs from the band's inner edge out to the canvas edge. */
function backdropRect(layout: RetargetingLayout, band: CopyBand): Rect {
  const copy = bandRect(layout, band);
  switch (band) {
    case 'top':
      return { x: 0, y: 0, width: layout.width, height: copy.y + copy.height };
    case 'bottom':
      return {
        x: 0,
        y: copy.y,
        width: layout.width,
        height: layout.height - copy.y,
      };
    case 'left':
      return { x: 0, y: 0, width: copy.x + copy.width, height: layout.height };
    case 'right':
      return {
        x: copy.x,
        y: 0,
        width: layout.width - copy.x,
        height: layout.height,
      };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function intersectionArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function pad(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

interface Cover {
  readonly scale: number;
  readonly slackX: number;
  readonly slackY: number;
}

function cover(source: Size, area: Size): Cover {
  const scale = Math.max(
    area.width / source.width,
    area.height / source.height
  );
  return {
    scale,
    slackX: Math.max(0, source.width * scale - area.width),
    slackY: Math.max(0, source.height * scale - area.height),
  };
}

interface Size {
  readonly width: number;
  readonly height: number;
}

function subjectOnCanvas(
  subject: SubjectBox,
  source: Size,
  fit: Cover,
  offset: { x: number; y: number },
  origin: { x: number; y: number }
): Rect {
  const sw = source.width * fit.scale;
  const sh = source.height * fit.scale;
  return {
    x: origin.x + subject.x * sw - offset.x,
    y: origin.y + subject.y * sh - offset.y,
    width: subject.width * sw,
    height: subject.height * sh,
  };
}

function centeredOffset(
  focus: { x: number; y: number },
  source: Size,
  fit: Cover,
  area: Size
): { x: number; y: number } {
  return {
    x: clamp(
      focus.x * source.width * fit.scale - area.width / 2,
      0,
      fit.slackX
    ),
    y: clamp(
      focus.y * source.height * fit.scale - area.height / 2,
      0,
      fit.slackY
    ),
  };
}

function cropFor(
  source: Size,
  fit: Cover,
  offset: { x: number; y: number },
  area: Size
): Rect {
  const width = Math.min(source.width, Math.round(area.width / fit.scale));
  const height = Math.min(source.height, Math.round(area.height / fit.scale));
  return {
    x: clamp(Math.round(offset.x / fit.scale), 0, source.width - width),
    y: clamp(Math.round(offset.y / fit.scale), 0, source.height - height),
    width,
    height,
  };
}

function roundRect(rect: Rect): Rect {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  return {
    x,
    y,
    width: Math.round(rect.x + rect.width) - x,
    height: Math.round(rect.y + rect.height) - y,
  };
}

function visibleShare(rect: Rect, canvas: Size): number {
  const area = rect.width * rect.height;
  if (area <= 0) return 0;
  return (
    intersectionArea(rect, {
      x: 0,
      y: 0,
      width: canvas.width,
      height: canvas.height,
    }) / area
  );
}

/** Gap between the padded subject and the band along the stacking axis. */
function clearance(subject: Rect, band: Rect, side: CopyBand): number {
  switch (side) {
    case 'top':
      return subject.y - (band.y + band.height);
    case 'bottom':
      return band.y - (subject.y + subject.height);
    case 'left':
      return subject.x - (band.x + band.width);
    case 'right':
      return band.x - (subject.x + subject.width);
  }
}

export interface PlanInput {
  readonly layout: RetargetingLayout;
  readonly source: Size;
  readonly subject?: SubjectBox | null;
  /**
   * Visual busyness of each candidate band over the centered crop (lower is
   * emptier). Used only when there is no subject box.
   */
  readonly busyness?: Partial<Record<CopyBand, number>>;
}

function overlayPlan(
  layout: RetargetingLayout,
  source: Size,
  band: CopyBand,
  offset: { x: number; y: number },
  fit: Cover,
  subject: Rect | null
): RetargetingLayoutPlan {
  const canvas = { width: layout.width, height: layout.height };
  return {
    key: layout.key,
    width: layout.width,
    height: layout.height,
    mode: 'overlay',
    band,
    safe: safeArea(layout),
    copy: bandRect(layout, band),
    backdrop: backdropRect(layout, band),
    hero: { x: 0, y: 0, ...canvas },
    crop: cropFor(source, fit, offset, canvas),
    subject: subject ? roundRect(subject) : null,
  };
}

/** Pick the copy band, crop and mode for one placement. Pure and deterministic. */
export function planRetargetingLayout(input: PlanInput): RetargetingLayoutPlan {
  const { layout, source } = input;
  const canvas = { width: layout.width, height: layout.height };
  const fit = cover(source, canvas);
  const bands = candidateBands(layout);
  const subject = input.subject ?? null;

  if (!subject) {
    const offset = centeredOffset({ x: 0.5, y: 0.5 }, source, fit, canvas);
    const busyness = input.busyness ?? {};
    const band = [...bands].sort(
      (a, b) =>
        (busyness[a] ?? Number.POSITIVE_INFINITY) -
        (busyness[b] ?? Number.POSITIVE_INFINITY)
    )[0];
    return overlayPlan(layout, source, band, offset, fit, null);
  }

  const focus = {
    x: subject.x + subject.width / 2,
    y: subject.y + subject.height / 2,
  };
  const centered = centeredOffset(focus, source, fit, canvas);
  const padding = Math.round(Math.min(layout.width, layout.height) * 0.04);
  const origin = { x: 0, y: 0 };

  let best: {
    band: CopyBand;
    offset: { x: number; y: number };
    shift: number;
    gap: number;
  } | null = null;

  for (const band of bands) {
    const copy = bandRect(layout, band);
    const offsets = [
      centered,
      { x: 0, y: 0 },
      { x: fit.slackX, y: fit.slackY },
    ];
    const base = subjectOnCanvas(subject, source, fit, { x: 0, y: 0 }, origin);
    // Offset that puts the padded subject exactly against the band edge.
    if (band === 'top') {
      offsets.push({
        x: centered.x,
        y: base.y - padding - (copy.y + copy.height),
      });
    } else if (band === 'bottom') {
      offsets.push({
        x: centered.x,
        y: base.y + base.height + padding - copy.y,
      });
    } else if (band === 'left') {
      offsets.push({
        x: base.x - padding - (copy.x + copy.width),
        y: centered.y,
      });
    } else {
      offsets.push({
        x: base.x + base.width + padding - copy.x,
        y: centered.y,
      });
    }

    for (const raw of offsets) {
      const offset = {
        x: clamp(raw.x, 0, fit.slackX),
        y: clamp(raw.y, 0, fit.slackY),
      };
      const placed = subjectOnCanvas(subject, source, fit, offset, origin);
      const padded = pad(placed, padding);
      if (intersectionArea(padded, copy) > 0) continue;
      if (visibleShare(placed, canvas) < MIN_SUBJECT_VISIBLE) continue;
      const shift = Math.hypot(offset.x - centered.x, offset.y - centered.y);
      const gap = clearance(padded, copy, band);
      if (
        !best ||
        shift < best.shift - 0.5 ||
        (Math.abs(shift - best.shift) <= 0.5 && gap > best.gap)
      ) {
        best = { band, offset, shift, gap };
      }
    }
  }

  if (best) {
    const placed = subjectOnCanvas(subject, source, fit, best.offset, origin);
    return overlayPlan(layout, source, best.band, best.offset, fit, placed);
  }

  // No crop clears the subject: copy goes on a solid panel on the side away
  // from the subject and the hero fills what remains.
  const band: CopyBand =
    layout.width > layout.height
      ? focus.x < 0.5
        ? 'right'
        : 'left'
      : focus.y < 0.5
        ? 'bottom'
        : 'top';
  const backdrop = backdropRect(layout, band);
  const hero: Rect =
    band === 'top'
      ? {
          x: 0,
          y: backdrop.height,
          width: layout.width,
          height: layout.height - backdrop.height,
        }
      : band === 'bottom'
        ? { x: 0, y: 0, width: layout.width, height: backdrop.y }
        : band === 'left'
          ? {
              x: backdrop.width,
              y: 0,
              width: layout.width - backdrop.width,
              height: layout.height,
            }
          : { x: 0, y: 0, width: backdrop.x, height: layout.height };
  const heroFit = cover(source, hero);
  const heroOffset = centeredOffset(focus, source, heroFit, hero);
  return {
    key: layout.key,
    width: layout.width,
    height: layout.height,
    mode: 'panel',
    band,
    safe: safeArea(layout),
    copy: bandRect(layout, band),
    backdrop,
    hero,
    crop: cropFor(source, heroFit, heroOffset, hero),
    subject: roundRect(
      subjectOnCanvas(subject, source, heroFit, heroOffset, {
        x: hero.x,
        y: hero.y,
      })
    ),
  };
}
