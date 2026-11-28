import type { MerchPhraseTier } from './phrase-wearability';
import type { FashionPrintLayoutKey } from './reference-library';

/**
 * Fashion strategies for the canonical AI merch path.
 *
 * Each strategy is one retail look from the reference library
 * (`reference-library.ts`) with its own illustration brief. The image model
 * draws only the illustration; the verified phrase is then set in real type
 * by the deterministic composer (`fashion-print.ts`) in `layout`. Keep the
 * five visual axes separate so adjective-only edits cannot collapse the
 * options into the same shirt again.
 *
 * Colour rule (Jovie design system): neutral ink first. An accent colour may
 * appear only as a thin line or edge, never as a filled block.
 *
 * @see docs/merch/FASHION_QUALITY_BAR.md
 */
export interface MerchDesignStrategy {
  readonly label: string;
  /** Reference library entry whose look this strategy sells. */
  readonly referenceKey: string;
  /** How the composer sets the phrase under the illustration. */
  readonly layout: Extract<
    FashionPrintLayoutKey,
    'graphic_slogan' | 'souvenir_script'
  >;
  /** The weakest phrase tier this strategy still flatters. */
  readonly minPhraseTier: Exclude<MerchPhraseTier, 'skip'>;
  readonly composition: string;
  readonly typographyRole: string;
  readonly motifSystem: string;
  readonly palette: string;
  readonly density: string;
}

export const MERCH_DESIGN_STRATEGIES: readonly MerchDesignStrategy[] = [
  {
    label: 'Night Icon',
    referenceKey: 'going_out_slogan',
    layout: 'graphic_slogan',
    minPhraseTier: 'support',
    composition:
      'one centred going-out icon at the upper chest with clean empty space around it',
    typographyRole:
      'the verified phrase in heavy condensed capitals directly under the icon, artist name as a tiny spaced credit',
    motifSystem:
      'a single going-out object such as a disco ball, cocktail glass, cherry pair, dice or lightning bolt, drawn as a crisp flat icon',
    palette:
      'bone white and warm grey on transparent, at most one thin pink outline',
    density: 'minimal density, one object only',
  },
  {
    label: 'Boardwalk Souvenir',
    referenceKey: 'boardwalk_souvenir',
    layout: 'souvenir_script',
    minPhraseTier: 'hero',
    composition:
      'a small round retro emblem centred above a script phrase, like a vintage resort tee',
    typographyRole:
      'the verified phrase as retro brush script with a swash underline, artist name as a small spaced-capitals line above it',
    motifSystem:
      'one sticker-like retro emblem such as a star burst, wave, sun or ferris wheel, flat with a thick outline',
    palette:
      'bone and faded cream on transparent with a slightly worn print texture, at most one thin pink edge',
    density: 'medium density inside the emblem, open space around it',
  },
  {
    label: 'Streetwear Graphic',
    referenceKey: 'streetwear_graphic',
    layout: 'graphic_slogan',
    minPhraseTier: 'support',
    composition:
      'one bold graphic object filling the centre of the chest, phrase locked tight underneath',
    typographyRole:
      'the verified phrase as a heavy condensed capitals bar under the graphic, artist name as a tiny credit',
    motifSystem:
      'one bold flat screen-print object such as a flame, rose, heart, star or charm, thick clean outlines, no gradients',
    palette:
      'bone white and mid grey on transparent, one thin blue keyline at most',
    density: 'high contrast, medium density',
  },
  {
    label: 'Tattoo Flash',
    referenceKey: 'boardwalk_souvenir',
    layout: 'souvenir_script',
    minPhraseTier: 'hero',
    composition:
      'a single tattoo-flash motif centred at the chest with an open field around it',
    typographyRole:
      'the verified phrase as flowing script beneath the motif, artist name as a small credit',
    motifSystem:
      'one classic tattoo-flash motif such as an anchor, heart, rose or star, bold linework with sparse shading',
    palette: 'bone linework with warm grey shading on transparent',
    density: 'medium density linework',
  },
  {
    label: 'Club Badge',
    referenceKey: 'streetwear_graphic',
    layout: 'graphic_slogan',
    minPhraseTier: 'support',
    composition:
      'a compact circular or shield badge centred on the chest, like a club or team crest',
    typographyRole:
      'the verified phrase in condensed capitals under the badge, artist name as a tiny credit',
    motifSystem:
      'one wordless crest with geometric borders, stars and a simple central symbol, no letters inside the badge',
    palette:
      'one-colour bone print on transparent with a thin violet edge at most',
    density: 'dense inside the badge, empty around it',
  },
  {
    label: 'Editorial Object',
    referenceKey: 'editorial_minimal',
    layout: 'graphic_slogan',
    minPhraseTier: 'support',
    composition:
      'a small fine-line object study sitting high on the chest with generous negative space',
    typographyRole:
      'the verified phrase as a modest capitals line beneath the object, artist name as a hairline credit',
    motifSystem:
      'one delicate single-weight line drawing of an everyday object such as a lighter, key, earring or perfume bottle',
    palette: 'ash grey hairlines on transparent, no accent',
    density: 'minimal density, hairline weight',
  },
];

const TIER_RANK: Record<MerchPhraseTier, number> = {
  skip: 0,
  support: 1,
  hero: 2,
};

/**
 * Strategies a phrase of this tier can carry. A phrase the wearability check
 * would skip only reaches generation when the artist picked it themselves, so
 * it gets the support-tier looks rather than none.
 */
export function strategiesForPhraseTier(
  tier: MerchPhraseTier
): readonly MerchDesignStrategy[] {
  const rank = Math.max(TIER_RANK[tier], TIER_RANK.support);
  return MERCH_DESIGN_STRATEGIES.filter(
    strategy => rank >= TIER_RANK[strategy.minPhraseTier]
  );
}
