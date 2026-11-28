/**
 * Deterministic type layouts for fashion merch prints.
 *
 * The image model never sets type (it misspells, invents marks and drifts
 * off brand). The phrase and the artist credit are set here, in real fonts, at
 * sizes fitted from measured glyph advances, so the shirt says exactly the
 * verified phrase and nothing else. No filler labels, no "merch series", no
 * Jovie branding on the garment.
 *
 * Pure: plans the print (what goes where, how big) and builds the element tree
 * the renderer rasterises. The plan is also what the print quality check
 * reads, so the check and the render can never disagree about what is on the
 * shirt.
 *
 * @see ./fashion-print.ts — renders a plan to a print-ready PNG
 * @see ./print-quality.ts — the deterministic quality gate
 * @see ./reference-library.ts — which layout each fashion reference uses
 */

import palette from '@/design/oklch-palette.json';
import designTokens from '@/design/tokens.json';
import { MERCH_FONT_ADVANCES, type MerchFontKey } from './fashion-font-metrics';
import type { FashionPrintLayoutKey } from './reference-library';

export const FASHION_PRINT_WIDTH = 4500;
export const FASHION_PRINT_HEIGHT = 5400;

/**
 * Printable chest area inside the 4500x5400 sheet. Matches the legacy print
 * sheet region the garment compositor crops, so everything planned inside it
 * lands on the shirt.
 */
export const FASHION_PRINT_SAFE_AREA = {
  left: 450,
  top: 420,
  width: 3600,
  height: 4300,
} as const;

/** Ink. Neutrals carry the design; one accent may appear only as a thin line. */
export const FASHION_PRINT_INK = {
  bone: designTokens.brand.cream,
  ash: designTokens.gray['8'],
} as const;

/** The brand accents, from the canonical palette. */
export const FASHION_PRINT_ACCENTS = {
  ion: palette.swatches.ion.dark.hex,
  ultra: palette.swatches.ultra.dark.hex,
  pulse: palette.swatches.pulse.dark.hex,
} as const;

export type FashionPrintAccent = keyof typeof FASHION_PRINT_ACCENTS;

export const FASHION_PRINT_FONT_FAMILIES: Record<MerchFontKey, string> = {
  anton: 'Jovie Merch Anton',
  dmSerifItalic: 'Jovie Merch Serif Italic',
  yellowtail: 'Jovie Merch Script',
  interSemiBold: 'Jovie Merch Inter',
};

export interface FashionPrintTextBlock {
  readonly role: 'phrase' | 'credit';
  readonly font: MerchFontKey;
  readonly lines: readonly string[];
  readonly fontSize: number;
  readonly lineHeight: number;
  /** Extra tracking in em. */
  readonly letterSpacingEm: number;
  readonly color: string;
  /** Top of the first line box, sheet pixels. */
  readonly top: number;
  /** Widest measured line, sheet pixels. */
  readonly measuredWidth: number;
}

export interface FashionPrintRule {
  readonly top: number;
  readonly width: number;
  readonly thickness: number;
  readonly color: string;
  readonly shape: 'straight' | 'swash';
}

export interface FashionPrintGraphicBox {
  readonly top: number;
  readonly size: number;
}

export interface FashionPrintPlan {
  readonly layout: FashionPrintLayoutKey;
  readonly phrase: string;
  readonly texts: readonly FashionPrintTextBlock[];
  readonly rules: readonly FashionPrintRule[];
  readonly graphic: FashionPrintGraphicBox | null;
  /** True when no verified phrase exists and the artist name is the phrase. */
  readonly nameOnly: boolean;
}

export interface FashionPrintInput {
  readonly layout: FashionPrintLayoutKey;
  readonly phrase: string | null;
  readonly artistName: string;
  readonly hasGraphic?: boolean;
  readonly accent?: FashionPrintAccent | null;
}

/** Measured advance width of one line, in em, including tracking. */
export function measureLineEm(
  text: string,
  font: MerchFontKey,
  letterSpacingEm = 0
): number {
  const advances = MERCH_FONT_ADVANCES[font];
  let width = 0;
  for (const char of text.replaceAll('’', "'")) {
    const code = char.codePointAt(0) ?? 0;
    const advance =
      code >= 32 && code <= 126 ? advances[code - 32] : advances[78 - 32];
    width += (advance ?? 0.5) + letterSpacingEm;
  }
  return Math.max(0, width - letterSpacingEm);
}

function words(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

/** Splits words into `count` lines with the most even measured widths. */
export function balanceLines(
  value: string,
  count: number,
  font: MerchFontKey
): string[] {
  const parts = words(value);
  if (count <= 1 || parts.length <= 1) return [parts.join(' ')];
  if (parts.length <= count) return parts;

  let best: string[] = [parts.join(' ')];
  let bestWidest = Number.POSITIVE_INFINITY;
  const search = (start: number, remaining: number, acc: string[]) => {
    if (remaining === 1) {
      const lines = [...acc, parts.slice(start).join(' ')];
      const widest = Math.max(...lines.map(line => measureLineEm(line, font)));
      if (widest < bestWidest) {
        bestWidest = widest;
        best = lines;
      }
      return;
    }
    for (let end = start + 1; end <= parts.length - remaining + 1; end++) {
      search(end, remaining - 1, [...acc, parts.slice(start, end).join(' ')]);
    }
  };
  search(0, count, []);
  return best;
}

function fitFontSize(
  lines: readonly string[],
  font: MerchFontKey,
  maxWidth: number,
  maxSize: number,
  letterSpacingEm = 0
): number {
  const widest = Math.max(
    ...lines.map(line => measureLineEm(line, font, letterSpacingEm))
  );
  if (widest <= 0) return maxSize;
  return Math.floor(Math.min(maxSize, maxWidth / widest));
}

function textBlock(
  input: Omit<FashionPrintTextBlock, 'measuredWidth'>
): FashionPrintTextBlock {
  const widest = Math.max(
    ...input.lines.map(line =>
      measureLineEm(line, input.font, input.letterSpacingEm)
    )
  );
  return { ...input, measuredWidth: Math.round(widest * input.fontSize) };
}

function blockHeight(block: FashionPrintTextBlock): number {
  return Math.round(block.lines.length * block.fontSize * block.lineHeight);
}

function creditBlock(
  artistName: string,
  top: number,
  fontSize: number,
  color: string = FASHION_PRINT_INK.ash
): FashionPrintTextBlock {
  const text = artistName.trim().toUpperCase();
  const maxWidth = FASHION_PRINT_SAFE_AREA.width * 0.7;
  const size = fitFontSize([text], 'interSemiBold', maxWidth, fontSize, 0.32);
  return textBlock({
    role: 'credit',
    font: 'interSemiBold',
    lines: [text],
    fontSize: size,
    lineHeight: 1.2,
    letterSpacingEm: 0.32,
    color,
    top,
  });
}

const SAFE_TOP = FASHION_PRINT_SAFE_AREA.top;
const SAFE_WIDTH = FASHION_PRINT_SAFE_AREA.width;
const SLOGAN_MAX_BLOCK_HEIGHT = 2650;

function planSloganStack(phrase: string, credit: string | null) {
  const upper = phrase.toUpperCase();
  const count = words(upper).length;
  const lines =
    count <= 3
      ? words(upper)
      : balanceLines(upper, Math.min(3, Math.ceil(count / 2)), 'anton');
  // Upper chest, not the whole torso: cap the block at ~9 inches tall.
  const maxByHeight = Math.floor(
    SLOGAN_MAX_BLOCK_HEIGHT / (lines.length * 0.98)
  );
  const fontSize = fitFontSize(
    lines,
    'anton',
    SAFE_WIDTH * 0.86,
    Math.min(1100, maxByHeight)
  );
  const phraseBlock = textBlock({
    role: 'phrase',
    font: 'anton',
    lines,
    fontSize,
    lineHeight: 0.98,
    letterSpacingEm: 0,
    color: FASHION_PRINT_INK.bone,
    top: SAFE_TOP + 300,
  });
  const texts: FashionPrintTextBlock[] = [phraseBlock];
  if (credit) {
    texts.push(
      creditBlock(credit, phraseBlock.top + blockHeight(phraseBlock) + 150, 110)
    );
  }
  return { texts, rules: [] as FashionPrintRule[], graphic: null };
}

function planSouvenirScript(
  phrase: string,
  credit: string | null,
  hasGraphic: boolean,
  accent: FashionPrintAccent | null
) {
  const graphic = hasGraphic ? { top: SAFE_TOP + 120, size: 1500 } : null;
  const creditTop = graphic ? graphic.top + graphic.size + 90 : SAFE_TOP + 380;
  const texts: FashionPrintTextBlock[] = [];
  let cursor = creditTop;
  if (credit) {
    const block = creditBlock(credit, creditTop, 110);
    texts.push(block);
    cursor = creditTop + blockHeight(block) + 60;
  }
  const lineCount = measureLineEm(phrase, 'yellowtail') > 7 ? 2 : 1;
  const lines = balanceLines(phrase, lineCount, 'yellowtail');
  const fontSize = fitFontSize(lines, 'yellowtail', SAFE_WIDTH * 0.82, 1000);
  const phraseBlock = textBlock({
    role: 'phrase',
    font: 'yellowtail',
    lines,
    fontSize,
    lineHeight: 1.05,
    letterSpacingEm: 0,
    color: FASHION_PRINT_INK.bone,
    top: cursor,
  });
  texts.push(phraseBlock);
  const rules: FashionPrintRule[] = [
    {
      top: phraseBlock.top + blockHeight(phraseBlock) + 20,
      width: Math.round(Math.min(SAFE_WIDTH * 0.78, phraseBlock.measuredWidth)),
      thickness: 22,
      color: accent ? FASHION_PRINT_ACCENTS[accent] : FASHION_PRINT_INK.bone,
      shape: 'swash',
    },
  ];
  return { texts, rules, graphic };
}

function planEditorialChest(phrase: string, credit: string | null) {
  const lower = phrase.toLocaleLowerCase();
  const lineCount = measureLineEm(lower, 'dmSerifItalic') > 9 ? 2 : 1;
  const lines = balanceLines(lower, lineCount, 'dmSerifItalic');
  const fontSize = fitFontSize(lines, 'dmSerifItalic', SAFE_WIDTH * 0.56, 360);
  const phraseBlock = textBlock({
    role: 'phrase',
    font: 'dmSerifItalic',
    lines,
    fontSize,
    lineHeight: 1.1,
    letterSpacingEm: 0,
    color: FASHION_PRINT_INK.bone,
    top: SAFE_TOP + 380,
  });
  const ruleTop = phraseBlock.top + blockHeight(phraseBlock) + 80;
  const texts: FashionPrintTextBlock[] = [phraseBlock];
  if (credit) texts.push(creditBlock(credit, ruleTop + 90, 76));
  return {
    texts,
    rules: [
      {
        top: ruleTop,
        width: 520,
        thickness: 8,
        color: FASHION_PRINT_INK.ash,
        shape: 'straight' as const,
      },
    ],
    graphic: null,
  };
}

function planGraphicSlogan(
  phrase: string,
  credit: string | null,
  hasGraphic: boolean
) {
  const graphic = hasGraphic ? { top: SAFE_TOP + 100, size: 2500 } : null;
  const upper = phrase.toUpperCase();
  const lines =
    measureLineEm(upper, 'anton') > 9
      ? balanceLines(upper, 2, 'anton')
      : [upper];
  const fontSize = fitFontSize(lines, 'anton', SAFE_WIDTH * 0.86, 560);
  const phraseBlock = textBlock({
    role: 'phrase',
    font: 'anton',
    lines,
    fontSize,
    lineHeight: 1,
    letterSpacingEm: 0,
    color: FASHION_PRINT_INK.bone,
    top: graphic ? graphic.top + graphic.size + 120 : SAFE_TOP + 600,
  });
  const texts: FashionPrintTextBlock[] = [phraseBlock];
  if (credit) {
    texts.push(
      creditBlock(credit, phraseBlock.top + blockHeight(phraseBlock) + 110, 100)
    );
  }
  return { texts, rules: [] as FashionPrintRule[], graphic };
}

/**
 * Plans one print. With no verified phrase, the artist name becomes the
 * phrase and no separate credit is set (a name-only shirt).
 */
export function planFashionPrint(input: FashionPrintInput): FashionPrintPlan {
  const phrase = input.phrase?.trim() || input.artistName.trim();
  const nameOnly = !input.phrase?.trim();
  const credit = nameOnly ? null : input.artistName.trim() || null;
  const accent = input.accent ?? null;

  let planned: Pick<FashionPrintPlan, 'texts' | 'rules' | 'graphic'>;
  switch (input.layout) {
    case 'slogan_stack':
      planned = planSloganStack(phrase, credit);
      break;
    case 'souvenir_script':
      planned = planSouvenirScript(
        phrase,
        credit,
        Boolean(input.hasGraphic),
        accent
      );
      break;
    case 'editorial_chest':
      planned = planEditorialChest(phrase, credit);
      break;
    case 'graphic_slogan':
      planned = planGraphicSlogan(phrase, credit, Boolean(input.hasGraphic));
      break;
  }

  return { layout: input.layout, phrase, nameOnly, ...planned };
}

/** Bottom edge of a text block's line boxes. */
export function textBlockBottom(block: FashionPrintTextBlock): number {
  return block.top + blockHeight(block);
}

type SatoriNode = {
  readonly type: string;
  readonly props: Record<string, unknown>;
};

function node(
  type: string,
  style: Record<string, unknown>,
  children?: unknown,
  extra: Record<string, unknown> = {}
): SatoriNode {
  return { type, props: { style, ...extra, children } };
}

function swashPath(width: number, thickness: number): string {
  const h = thickness * 3;
  return `M ${thickness} ${h * 0.7} C ${width * 0.3} ${-h * 0.1}, ${width * 0.62} ${h * 1.4}, ${width - thickness} ${h * 0.35}`;
}

/**
 * The element tree for the type layer (phrase, credit, rules). The graphic,
 * when there is one, is composited underneath by the renderer.
 */
export function buildFashionTypeLayer(plan: FashionPrintPlan): SatoriNode {
  const children: SatoriNode[] = [];

  for (const block of plan.texts) {
    block.lines.forEach((line, index) => {
      const lineBox = block.fontSize * block.lineHeight;
      children.push(
        node(
          'div',
          {
            position: 'absolute',
            left: 0,
            top: Math.round(block.top + index * lineBox),
            width: FASHION_PRINT_WIDTH,
            height: Math.round(lineBox),
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            fontFamily: FASHION_PRINT_FONT_FAMILIES[block.font],
            fontSize: block.fontSize,
            lineHeight: block.lineHeight,
            letterSpacing: `${block.letterSpacingEm}em`,
            color: block.color,
            whiteSpace: 'nowrap',
          },
          line
        )
      );
    });
  }

  for (const rule of plan.rules) {
    const left = Math.round((FASHION_PRINT_WIDTH - rule.width) / 2);
    if (rule.shape === 'straight') {
      children.push(
        node('div', {
          position: 'absolute',
          left,
          top: rule.top,
          width: rule.width,
          height: rule.thickness,
          backgroundColor: rule.color,
        })
      );
      continue;
    }
    const height = rule.thickness * 3;
    children.push(
      node(
        'svg',
        { position: 'absolute', left, top: rule.top },
        node('path', {}, undefined, {
          d: swashPath(rule.width, rule.thickness),
          stroke: rule.color,
          strokeWidth: rule.thickness,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        {
          width: rule.width,
          height,
          viewBox: `0 0 ${rule.width} ${height}`,
        }
      )
    );
  }

  return node(
    'div',
    {
      position: 'relative',
      display: 'flex',
      width: FASHION_PRINT_WIDTH,
      height: FASHION_PRINT_HEIGHT,
    },
    children
  );
}
