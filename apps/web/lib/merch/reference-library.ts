/**
 * The merch reference library: the shelves a Jovie shirt has to hold its own
 * on.
 *
 * Tim's test (Nov 28 2026): would someone buy it not knowing the band? A Jovie
 * tee should look as good as the fashion graphic tees at the mall (Express,
 * Guess, Fashion Nova), not look out of place on the Victoria's Secret PINK or
 * Calvin Klein sites, and pass the Supreme test: "someone's wearing a Supreme
 * t-shirt, they're wearing a Tim White t-shirt, no one thinks twice."
 *
 * Each entry describes one retail genre in design terms a generator can act
 * on. Brand names live only in `shelf`, as the human reference for reviewers
 * and for Tim's A/B picks. They never reach an image prompt: the generator
 * gets the look, never a logo, a trademark or a store's trade dress.
 *
 * Grow this library with Tim's picks: every A/B he makes becomes a new entry
 * or a sharper `look`. Picture references (curated images) slot in as
 * `exampleImages` once they exist; until then the words carry the reference.
 *
 * @see docs/merch/FASHION_QUALITY_BAR.md
 */

import type { MerchPhraseTier } from './phrase-wearability';

/** The deterministic type layouts the print composer knows how to set. */
export type FashionPrintLayoutKey =
  | 'slogan_stack'
  | 'souvenir_script'
  | 'editorial_chest'
  | 'graphic_slogan';

export interface MerchFashionReference {
  readonly key: string;
  readonly label: string;
  /** Who sells this look today. Human reference only, never prompted. */
  readonly shelf: string;
  /** The buyer moment this shirt is for. */
  readonly moment: string;
  /** The look, in brand-free design language. Safe to put in a prompt. */
  readonly look: string;
  /** What the illustration layer (if any) should be. Brand free. */
  readonly illustration: string;
  /** How the phrase is set. */
  readonly layout: FashionPrintLayoutKey;
  /** The weakest phrase tier this look still flatters. */
  readonly minPhraseTier: Exclude<MerchPhraseTier, 'skip'>;
  /** Curated picture references, once Tim has picked some. */
  readonly exampleImages: readonly string[];
}

export const MERCH_FASHION_REFERENCES: readonly MerchFashionReference[] = [
  {
    key: 'going_out_slogan',
    label: 'Going-out slogan tee',
    shelf: 'Fashion Nova, PINK, mall slogan tees',
    moment:
      'First weekend out with friends; the shirt is the joke everyone at the bar repeats.',
    look: 'oversized condensed capitals stacked edge to edge across the chest, tight leading, one ink colour, confident and loud, nothing else on the front',
    illustration: 'none; the words are the graphic',
    layout: 'slogan_stack',
    minPhraseTier: 'hero',
    exampleImages: [],
  },
  {
    key: 'boardwalk_souvenir',
    label: 'Boardwalk souvenir tee',
    shelf: 'South Street and boardwalk souvenir shops, vintage resort tees',
    moment:
      'Flipping through the tee rack in a souvenir shop between a show and a late slice.',
    look: 'retro brush script with a swash underline, a small spaced-capitals credit line, warm vintage feel, slightly worn single-colour print',
    illustration:
      'one small retro emblem such as a star burst, wave, sun, cherry or lightning bolt, flat and sticker-like, no scenery',
    layout: 'souvenir_script',
    minPhraseTier: 'hero',
    exampleImages: [],
  },
  {
    key: 'editorial_minimal',
    label: 'Quiet editorial chest print',
    shelf: 'Calvin Klein, Guess, premium basics with a small chest print',
    moment:
      'A good tee under a jacket; it reads as taste first and as a band shirt never.',
    look: 'small italic serif set at the upper chest, generous empty space, a hairline rule, tiny spaced-capitals credit, quiet and expensive',
    illustration: 'none, or a single hairline mark',
    layout: 'editorial_chest',
    minPhraseTier: 'support',
    exampleImages: [],
  },
  {
    key: 'streetwear_graphic',
    label: 'Streetwear graphic tee',
    shelf: 'Supreme-tier streetwear graphic tees, skate and club shirts',
    moment:
      'Worn to the club next to a hype-brand tee; nobody thinks twice about which is which.',
    look: 'one bold central graphic with the phrase set in heavy condensed capitals directly beneath it, screen-print flat colour, high contrast',
    illustration:
      'one bold flat screen-print graphic object, icon-like and centred, thick clean outlines, no gradients, no scenery, no text',
    layout: 'graphic_slogan',
    minPhraseTier: 'support',
    exampleImages: [],
  },
];

const TIER_RANK: Record<MerchPhraseTier, number> = {
  skip: 0,
  support: 1,
  hero: 2,
};

/** References a phrase of this tier can carry, best first. */
export function referencesForPhraseTier(
  tier: MerchPhraseTier
): readonly MerchFashionReference[] {
  return MERCH_FASHION_REFERENCES.filter(
    reference => TIER_RANK[tier] >= TIER_RANK[reference.minPhraseTier]
  );
}

export function getMerchFashionReference(
  key: string
): MerchFashionReference | null {
  return (
    MERCH_FASHION_REFERENCES.find(reference => reference.key === key) ?? null
  );
}

/** Prompt lines that brief the image model on a strategy's retail look. */
export function merchReferencePromptLines(key: string): readonly string[] {
  const reference = getMerchFashionReference(key);
  if (!reference) return [];
  return [
    `Retail look: ${reference.look}. Buyer moment: ${reference.moment}`,
    `Illustration brief: ${reference.illustration}.`,
  ];
}
