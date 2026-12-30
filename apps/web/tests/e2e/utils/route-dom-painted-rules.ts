import type { Page } from '@playwright/test';
import { collectControlRules } from './route-dom-painted-controls';
import { collectInkRules } from './route-dom-painted-ink';
import { createPaintedKit } from './route-dom-painted-kit';

/**
 * Painted design rules. Source checks read class names; these read what the
 * browser drew, so a rule holds whatever file, primitive or token the break
 * came through (JOV-18371). Every kind has a planted break and a clean neighbour in
 * tests/product-screenshots/fixtures/route-dom-painted-rules-fixtures.ts (a missing one
 * is a type error), and scripts/anti-slop/rulebook.config.json maps every kind
 * to the rules it proves.
 *
 * Numbers live here once. Change a rule here, never in a route.
 */
export const PAINTED_RULES = {
  /** Space above and below a label stays under this share of the side space. */
  controlInsetRatioMax: 0.8,
  /** Side space of a 32px button (Tim, 2026-12-27). Smaller faces scale. */
  controlSideMin: 16,
  /** Tallest visible control face, public pages and app (DETAILS.md). */
  controlHeightMax: 32,
  /** Smallest text anywhere (TASTE 9, ASR-005). */
  minTextPx: 12,
  /** OKLCH chroma, after opacity, above which ink or paint reads as a colour. */
  chroma: 0.07,
  /** A coloured block larger than this on both sides is a fill, not a mark. */
  fillMinSidePx: 24,
  /** Hues further apart than this are two accents. */
  hueGapDeg: 32,
  /** A straight rule longer than this must fade at both ends (TASTE 13). */
  dividerMinPx: 240,
  /** Every data table row (Tim, 2026-12-25). */
  tableRowPx: 40,
  /** Covers may be scaled, never cropped (DESIGN.md lock 1). */
  artAspectDrift: 0.03,
} as const;

export const PAINTED_RULE_KINDS = [
  'control-inset',
  'control-height',
  'press-scale',
  'small-text',
  'off-font',
  'uppercase-label',
  'accent-text',
  'accent-fill',
  'two-hue-gradient',
  'mixed-accents',
  'hard-divider',
  'bevel',
  'cropped-art',
  'extra-page-header',
  'two-primary-actions',
  'text-columns',
  'table-row-height',
] as const;
export type PaintedRuleKind = (typeof PAINTED_RULE_KINDS)[number];

/** `app` adds the table rules; public pages set tables as prose. */
export type PaintedSurface = 'marketing' | 'public-profile' | 'app';

export interface PaintedRuleFinding {
  readonly kind: PaintedRuleKind;
  readonly message: string;
  readonly elements: readonly string[];
  /** Names the shared cause, so one primitive's break is one debt, not many. */
  readonly signature?: string;
  readonly measurements?: Readonly<Record<string, number>>;
}

export async function inspectPaintedRules(
  page: Page,
  surface: PaintedSurface
): Promise<readonly PaintedRuleFinding[]> {
  const source = `(() => {
    const kit = (${createPaintedKit.toString()})(${JSON.stringify(PAINTED_RULES)});
    (${collectControlRules.toString()})(kit, ${JSON.stringify(surface)});
    (${collectInkRules.toString()})(kit);
    return kit.findings;
  })()`;
  return page.evaluate<readonly PaintedRuleFinding[]>(source);
}
