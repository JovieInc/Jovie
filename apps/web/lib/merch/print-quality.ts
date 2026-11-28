/**
 * Deterministic merch print quality gate.
 *
 * The bar is written up in docs/merch/FASHION_QUALITY_BAR.md. This file is the
 * part of it a machine can decide without taste: the shirt says the verified
 * phrase and nothing else, the phrase is the hero, the artist is a small
 * credit, everything prints inside the chest area at printable sizes, and
 * colour follows the Jovie rule (neutrals carry the design, an accent only
 * ever appears as a thin line).
 *
 * A print that fails is not shown to the artist: the generator drops that
 * option and records why.
 */

import {
  FASHION_PRINT_ACCENTS,
  FASHION_PRINT_INK,
  FASHION_PRINT_SAFE_AREA,
  type FashionPrintPlan,
  textBlockBottom,
} from './fashion-print-layout';
import type { MerchPhraseTier } from './phrase-wearability';

export interface MerchPrintQualityResult {
  readonly passed: boolean;
  readonly failures: readonly string[];
}

/** Template filler that made earlier shirts read as a SaaS export. */
export const MERCH_FORBIDDEN_PRINT_COPY = [
  'jovie',
  'merch series',
  'signature uniform',
  'limited object',
  'wear the world',
  'creator world',
  'archive piece',
  'live signal',
  'wear the sound',
  'artist world',
] as const;

const NEUTRAL_INK = new Set<string>(
  Object.values(FASHION_PRINT_INK).map(color => color.toUpperCase())
);
const ACCENT_INK = new Set<string>(
  Object.values(FASHION_PRINT_ACCENTS).map(color => color.toUpperCase())
);

/** ~0.2 inch letter height at 300 dpi on the 15x18 inch sheet. */
export const MERCH_MIN_PRINT_FONT_PX = 60;
/** Thinner lines break up in DTG and embroidery. */
export const MERCH_MIN_RULE_PX = 6;
/** An accent may be a line, never a filled shape. */
export const MERCH_MAX_ACCENT_RULE_PX = 28;
/** The credit stays a signature: at most this share of the phrase size. */
export const MERCH_MAX_CREDIT_TO_PHRASE_RATIO = 0.4;

const HERO_LAYOUTS = new Set(['slogan_stack', 'souvenir_script']);

export function checkFashionPrintPlan(
  plan: FashionPrintPlan,
  context: { readonly phraseTier: MerchPhraseTier | null }
): MerchPrintQualityResult {
  const failures: string[] = [];
  const safeBottom =
    FASHION_PRINT_SAFE_AREA.top + FASHION_PRINT_SAFE_AREA.height;

  const phraseBlocks = plan.texts.filter(text => text.role === 'phrase');
  const creditBlocks = plan.texts.filter(text => text.role === 'credit');
  if (phraseBlocks.length !== 1) failures.push('phrase: exactly one phrase');

  if (!plan.nameOnly) {
    if (context.phraseTier === 'skip') {
      failures.push('phrase: does not stand on its own');
    }
    if (context.phraseTier === 'support' && HERO_LAYOUTS.has(plan.layout)) {
      failures.push('phrase: too weak to be the whole shirt');
    }
  }

  const phrase = phraseBlocks[0];
  for (const credit of creditBlocks) {
    if (
      phrase &&
      credit.fontSize > phrase.fontSize * MERCH_MAX_CREDIT_TO_PHRASE_RATIO
    ) {
      failures.push('hierarchy: artist credit competes with the phrase');
    }
  }

  const allCopy = plan.texts
    .flatMap(text => text.lines)
    .join(' ')
    .toLocaleLowerCase();
  for (const filler of MERCH_FORBIDDEN_PRINT_COPY) {
    if (allCopy.includes(filler)) failures.push(`copy: filler "${filler}"`);
  }

  for (const text of plan.texts) {
    if (text.fontSize < MERCH_MIN_PRINT_FONT_PX) {
      failures.push(`print: ${text.role} below minimum size`);
    }
    // Every block is centred on the sheet, so width alone decides left/right.
    if (text.measuredWidth > FASHION_PRINT_SAFE_AREA.width) {
      failures.push(`print: ${text.role} wider than the chest area`);
    }
    if (
      text.top < FASHION_PRINT_SAFE_AREA.top ||
      textBlockBottom(text) > safeBottom
    ) {
      failures.push(`print: ${text.role} outside the chest area`);
    }
    if (!NEUTRAL_INK.has(text.color.toUpperCase())) {
      failures.push(`colour: ${text.role} is not neutral ink`);
    }
  }

  for (const rule of plan.rules) {
    const color = rule.color.toUpperCase();
    if (rule.thickness < MERCH_MIN_RULE_PX) {
      failures.push('print: rule too thin to print');
    }
    if (ACCENT_INK.has(color) && rule.thickness > MERCH_MAX_ACCENT_RULE_PX) {
      failures.push('colour: accent used as a fill, not a line');
    }
    if (!ACCENT_INK.has(color) && !NEUTRAL_INK.has(color)) {
      failures.push('colour: rule outside the palette');
    }
    if (rule.width > FASHION_PRINT_SAFE_AREA.width || rule.top > safeBottom) {
      failures.push('print: rule outside the chest area');
    }
  }

  if (plan.graphic) {
    const graphicBottom = plan.graphic.top + plan.graphic.size;
    if (
      plan.graphic.size > FASHION_PRINT_SAFE_AREA.width ||
      plan.graphic.top < FASHION_PRINT_SAFE_AREA.top ||
      graphicBottom > safeBottom
    ) {
      failures.push('print: graphic outside the chest area');
    }
    if (phrase && phrase.top < graphicBottom) {
      failures.push('layout: phrase overlaps the graphic');
    }
  }

  return { passed: failures.length === 0, failures };
}

/** Pixel facts read back from a rendered print. */
export interface MerchPrintPixelStats {
  readonly cornersTransparent: boolean;
  /** Share of the chest area with visible ink, 0-1. */
  readonly inkCoverage: number;
  /** Visible pixels outside the chest area. */
  readonly inkOutsideSafeArea: number;
}

export const MERCH_MIN_INK_COVERAGE = 0.004;
export const MERCH_MAX_INK_COVERAGE = 0.55;

export function checkFashionPrintPixels(
  stats: MerchPrintPixelStats
): MerchPrintQualityResult {
  const failures: string[] = [];
  if (!stats.cornersTransparent) {
    failures.push('print: background is not transparent');
  }
  if (stats.inkCoverage < MERCH_MIN_INK_COVERAGE) {
    failures.push('print: almost nothing printed');
  }
  if (stats.inkCoverage > MERCH_MAX_INK_COVERAGE) {
    failures.push('print: ink block too heavy to wear');
  }
  if (stats.inkOutsideSafeArea > 0) {
    failures.push('print: ink outside the chest area');
  }
  return { passed: failures.length === 0, failures };
}
