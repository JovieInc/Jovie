import type { RetargetingLayout, RetargetingLayoutKey } from '../layouts';
import {
  area,
  clamp,
  coverScale,
  type Drawn,
  drawn,
  type FractionBox,
  focusPlacement,
  intersect,
  type Point,
  pad,
  type Rect,
  roundRect,
  type Size,
  transform,
  visibleShare,
} from './geometry';

export type { Rect } from './geometry';

/** A box in source-image fractions, 0-1. */
export type SubjectBox = FractionBox;

/**
 * What the generation step knows about people in the hero.
 * - `person`: `person` covers every visible part of every person (hair, arms,
 *   instrument); `face` is optional and only steers framing.
 * - `none`: the hero is confidently person-free.
 * - `unknown`: no reliable person coverage, e.g. only a face detector ran or
 *   it found nothing. Copy never sits on the hero in this case.
 */
export type HeroSubject =
  | {
      readonly kind: 'person';
      readonly person: SubjectBox;
      readonly face?: SubjectBox | null;
    }
  | { readonly kind: 'none' }
  | { readonly kind: 'unknown' };

export type CopyBand = 'top' | 'bottom' | 'left' | 'right';

/**
 * `overlay`: copy sits on a full-bleed hero inside a band verified clear of
 * the whole person. `panel`: copy sits on a solid brand panel and the hero is
 * drawn only outside it.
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
  /** Scrim (overlay) or solid panel (panel) behind the copy. */
  readonly backdrop: Rect;
  /** Canvas area the hero may occupy: the whole canvas, or all but the panel. */
  readonly area: Rect;
  /** `cover` fills `area`; `contain` scales down so the person fits whole. */
  readonly fit: 'cover' | 'contain';
  /** Canvas rect the hero pixels are drawn into, inside `area`. */
  readonly hero: Rect;
  /** Source-pixel region drawn into `hero`. */
  readonly crop: Rect;
  /** Person box transformed into canvas pixels (unclipped), or null. */
  readonly subject: Rect | null;
  /** Share of the transformed person box drawn in `hero`; 1 when there is none. */
  readonly subjectVisible: number;
}

export class NoSafeLayoutError extends Error {
  constructor(readonly layout: RetargetingLayoutKey) {
    super(
      `no ${layout} layout keeps ${Math.round(MIN_SUBJECT_VISIBLE * 100)}% of the person visible with copy clear of them`
    );
    this.name = 'NoSafeLayoutError';
  }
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

/** Least share of the person box that must be drawn, in any mode. */
export const MIN_SUBJECT_VISIBLE = 0.95;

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
export function backdropRect(layout: RetargetingLayout, band: CopyBand): Rect {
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

function panelArea(layout: RetargetingLayout, band: CopyBand): Rect {
  const b = backdropRect(layout, band);
  switch (band) {
    case 'top':
      return {
        x: 0,
        y: b.height,
        width: layout.width,
        height: layout.height - b.height,
      };
    case 'bottom':
      return { x: 0, y: 0, width: layout.width, height: b.y };
    case 'left':
      return {
        x: b.width,
        y: 0,
        width: layout.width - b.width,
        height: layout.height,
      };
    case 'right':
      return { x: 0, y: 0, width: b.x, height: layout.height };
  }
}

function center(box: SubjectBox): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export interface PlanInput {
  readonly layout: RetargetingLayout;
  readonly source: Size;
  readonly subject?: HeroSubject;
  /**
   * Visual busyness of each candidate band over the centred full-bleed crop
   * (lower is emptier). Picks the overlay band for a person-free hero and the
   * panel side for an unknown one.
   */
  readonly busyness?: Partial<Record<CopyBand, number>>;
}

function plan(
  layout: RetargetingLayout,
  mode: CopyMode,
  band: CopyBand,
  target: Rect,
  fit: 'cover' | 'contain',
  d: Drawn,
  subject: Rect | null
): RetargetingLayoutPlan {
  return {
    key: layout.key,
    width: layout.width,
    height: layout.height,
    mode,
    band,
    safe: safeArea(layout),
    copy: bandRect(layout, band),
    backdrop: backdropRect(layout, band),
    area: target,
    fit,
    hero: d.hero,
    crop: d.crop,
    subject: subject ? roundRect(subject) : null,
    subjectVisible: subject ? visibleShare(subject, d.hero) : 1,
  };
}

function quietest(
  bands: readonly CopyBand[],
  busyness: Partial<Record<CopyBand, number>> = {}
): CopyBand[] {
  return [...bands].sort(
    (a, b) =>
      (busyness[a] ?? Number.POSITIVE_INFINITY) -
      (busyness[b] ?? Number.POSITIVE_INFINITY)
  );
}

function fullCanvas(layout: RetargetingLayout): Rect {
  return { x: 0, y: 0, width: layout.width, height: layout.height };
}

/** Overlay for a person: every candidate placement, verified after the crop. */
function personOverlay(
  layout: RetargetingLayout,
  source: Size,
  person: SubjectBox,
  focus: Point
): RetargetingLayoutPlan | null {
  const canvas = fullCanvas(layout);
  const scale = coverScale(source, canvas);
  const centred = focusPlacement(source, canvas, scale, focus);
  const padding = Math.round(Math.min(layout.width, layout.height) * 0.04);
  const sw = source.width * scale;
  const sh = source.height * scale;
  const minX = canvas.width - sw;
  const minY = canvas.height - sh;
  let best: { plan: RetargetingLayoutPlan; shift: number } | null = null;

  for (const band of candidateBands(layout)) {
    const backdrop = backdropRect(layout, band);
    const base = transform(person, source, { x: 0, y: 0, scale });
    const edge: Point =
      band === 'top'
        ? { x: centred.x, y: backdrop.y + backdrop.height + padding - base.y }
        : band === 'bottom'
          ? { x: centred.x, y: backdrop.y - padding - base.y - base.height }
          : band === 'left'
            ? {
                x: backdrop.x + backdrop.width + padding - base.x,
                y: centred.y,
              }
            : { x: backdrop.x - padding - base.x - base.width, y: centred.y };
    const candidates: Point[] = [
      centred,
      { x: 0, y: 0 },
      { x: minX, y: minY },
      edge,
    ];
    for (const raw of candidates) {
      const p = {
        x: clamp(raw.x, minX, 0),
        y: clamp(raw.y, minY, 0),
        scale,
      };
      const d = drawn(source, canvas, p);
      if (!d) continue;
      const subject = transform(person, source, p);
      if (area(intersect(pad(subject, padding), backdrop)) > 0) continue;
      if (visibleShare(subject, d.hero) < MIN_SUBJECT_VISIBLE) continue;
      const shift = Math.hypot(p.x - centred.x, p.y - centred.y);
      if (!best || shift < best.shift - 0.5) {
        best = {
          plan: plan(layout, 'overlay', band, canvas, 'cover', d, subject),
          shift,
        };
      }
    }
  }
  return best?.plan ?? null;
}

/** Panel for a person: cover first, then a contained fit, each verified. */
function personPanel(
  layout: RetargetingLayout,
  source: Size,
  person: SubjectBox,
  focus: Point
): RetargetingLayoutPlan | null {
  const personCentre = center(person);
  const landscape = layout.width > layout.height;
  const away: CopyBand = landscape
    ? personCentre.x < 0.5
      ? 'right'
      : 'left'
    : personCentre.y < 0.5
      ? 'bottom'
      : 'top';
  const bands = [away, ...candidateBands(layout).filter(b => b !== away)];
  const attempts: { band: CopyBand; fit: 'cover' | 'contain' }[] = [
    ...bands.map(band => ({ band, fit: 'cover' as const })),
    ...bands.map(band => ({ band, fit: 'contain' as const })),
  ];
  for (const { band, fit } of attempts) {
    const target = panelArea(layout, band);
    const cover = coverScale(source, target);
    const scale =
      fit === 'cover'
        ? cover
        : Math.min(
            cover,
            target.width / (person.width * source.width),
            target.height / (person.height * source.height)
          );
    const p = focusPlacement(
      source,
      target,
      scale,
      fit === 'cover' ? focus : personCentre
    );
    const d = drawn(source, target, p);
    if (!d) continue;
    const subject = transform(person, source, p);
    if (visibleShare(subject, d.hero) < MIN_SUBJECT_VISIBLE) continue;
    return plan(layout, 'panel', band, target, fit, d, subject);
  }
  return null;
}

/**
 * Pick the copy band, crop and mode for one placement. Pure and
 * deterministic. Throws NoSafeLayoutError when no layout keeps the person
 * visible with copy clear of them.
 */
export function planRetargetingLayout(input: PlanInput): RetargetingLayoutPlan {
  const { layout, source } = input;
  const subject = input.subject ?? { kind: 'unknown' };
  const canvas = fullCanvas(layout);

  if (subject.kind === 'person') {
    const focus = center(subject.face ?? subject.person);
    const result =
      personOverlay(layout, source, subject.person, focus) ??
      personPanel(layout, source, subject.person, focus);
    if (!result) throw new NoSafeLayoutError(layout.key);
    return result;
  }

  const [band] = quietest(candidateBands(layout), input.busyness);
  if (subject.kind === 'none') {
    const scale = coverScale(source, canvas);
    const p = focusPlacement(source, canvas, scale, { x: 0.5, y: 0.5 });
    const d = drawn(source, canvas, p);
    if (!d) throw new NoSafeLayoutError(layout.key);
    return plan(layout, 'overlay', band, canvas, 'cover', d, null);
  }

  // Unknown coverage: copy on a panel over the emptiest region, never on the hero.
  const target = panelArea(layout, band);
  const p = focusPlacement(source, target, coverScale(source, target), {
    x: 0.5,
    y: 0.5,
  });
  const d = drawn(source, target, p);
  if (!d) throw new NoSafeLayoutError(layout.key);
  return plan(layout, 'panel', band, target, 'cover', d, null);
}

/** The centred full-bleed crop busyness is measured on. */
export function centredCoverCrop(
  layout: RetargetingLayout,
  source: Size
): Rect {
  const canvas = fullCanvas(layout);
  const p = focusPlacement(source, canvas, coverScale(source, canvas), {
    x: 0.5,
    y: 0.5,
  });
  const d = drawn(source, canvas, p);
  return d ? d.crop : { x: 0, y: 0, ...source };
}
