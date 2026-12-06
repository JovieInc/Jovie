/**
 * Founder accent rotation for public-profile mode cards (Tim, 2026-09-26).
 * Canonical rule: docs/design-system/DETAILS.md "Accent color follows the
 * founder rotation rule".
 *
 * - Background only: the accent tints a card's background gradient. Text,
 *   glyphs, and CTAs stay neutral, and the focus/link accent never rotates.
 * - Brand hues only: Ion (blue), Ultra (purple), Pulse (pink), as thin edges
 *   or glows. Nothing earth-toned or orange; green and red are semantic only
 *   and never decorative (Tim, 2026-12-05).
 * - Visual order: Ion → Ultra → Pulse, wrapping. Adjacent cards never share an
 *   accent.
 * - Image anchor: a card carrying artwork or a photo may name the accent that
 *   complements its art. That anchor wins (unless it would repeat the previous
 *   card), the rotation continues from it, and the card is desaturated
 *   strongly so the art wins.
 *
 * Pure and deterministic: the same card list always yields the same accents,
 * so server and client renders agree.
 */

export const PROFILE_CARD_ACCENTS = Object.freeze([
  'ion',
  'ultra',
  'pulse',
] as const);

export type ProfileCardAccent = (typeof PROFILE_CARD_ACCENTS)[number];

/**
 * `text` cards keep more chroma. `art` cards sit behind artwork or a photo and
 * are desaturated strongly (lower OKLCH chroma only) so the art wins.
 */
export type ProfileCardAccentStrength = 'text' | 'art';

export interface ProfileCardAccentInput {
  /** Accent that best complements the card's artwork, when it has any. */
  readonly imageAnchor?: ProfileCardAccent | null;
  /** The card carries artwork or a photo (drives the desaturation level). */
  readonly hasImage?: boolean;
}

export interface ProfileCardAccentAssignment {
  readonly accent: ProfileCardAccent;
  readonly strength: ProfileCardAccentStrength;
}

/**
 * Default anchor for release artwork until per-artwork palette data exists.
 * Pulse is the choice for the featured Listen card so Events (Ion) and Get
 * updates (Ultra) keep their own hue. Callers with real palette data pass their own anchor.
 */
export const DEFAULT_ARTWORK_ACCENT: ProfileCardAccent = 'pulse';

function nextInCycle(
  cycle: readonly ProfileCardAccent[],
  previous: ProfileCardAccent | null,
  isEligible: (accent: ProfileCardAccent) => boolean
): ProfileCardAccent | null {
  const previousIndex = previous ? cycle.indexOf(previous) : -1;
  for (let step = 1; step <= cycle.length; step += 1) {
    const candidate =
      cycle[(previousIndex + step + cycle.length) % cycle.length];
    if (candidate && candidate !== previous && isEligible(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Assign one accent per card, in visual order.
 */
export function resolveProfileCardAccents(
  cards: readonly ProfileCardAccentInput[]
): ProfileCardAccentAssignment[] {
  const used = new Set<ProfileCardAccent>();
  const assignments: ProfileCardAccentAssignment[] = [];
  let previous: ProfileCardAccent | null = null;

  for (const card of cards) {
    const anchor = card.imageAnchor ?? null;
    const accent: ProfileCardAccent =
      anchor && anchor !== previous
        ? anchor
        : (nextInCycle(
            PROFILE_CARD_ACCENTS,
            previous,
            item => !used.has(item)
          ) ??
          // Every accent is spent: keep cycling, never repeating the
          // previous card.
          nextInCycle(PROFILE_CARD_ACCENTS, previous, () => true) ??
          'ion');

    used.add(accent);
    previous = accent;
    assignments.push({
      accent,
      strength: card.hasImage || anchor ? 'art' : 'text',
    });
  }

  return assignments;
}

/**
 * Mode cards on the public profile, in desktop visual order: the featured
 * Selected work (Listen) card, Events, Get updates, then Payments. Each kind
 * has a fixed hue so a card keeps its identity across surfaces, and neighbours
 * in this order never share one.
 */
export const PROFILE_MODE_CARD_ORDER = Object.freeze([
  'listen',
  'events',
  'stay-close',
  'payments',
] as const);

export type ProfileModeCardKind = (typeof PROFILE_MODE_CARD_ORDER)[number];

const MODE_CARD_ACCENT: Readonly<
  Record<ProfileModeCardKind, ProfileCardAccent>
> = Object.freeze({
  listen: 'pulse',
  events: 'ion',
  'stay-close': 'ultra',
  payments: 'ion',
});

export function resolveProfileModeCardAccents(
  options: Readonly<{
    /** Anchor for the featured Listen card when it shows artwork. */
    readonly listenArtworkAccent?: ProfileCardAccent | null;
  }> = {}
): Readonly<Record<ProfileModeCardKind, ProfileCardAccentAssignment>> {
  const anchor = options.listenArtworkAccent ?? null;
  // An anchor equal to the Events hue would repeat on the neighbouring card.
  const listen: ProfileCardAccent =
    anchor && anchor !== MODE_CARD_ACCENT.events
      ? anchor
      : MODE_CARD_ACCENT.listen;

  return Object.freeze(
    Object.fromEntries(
      PROFILE_MODE_CARD_ORDER.map(kind => [
        kind,
        {
          accent: kind === 'listen' ? listen : MODE_CARD_ACCENT[kind],
          strength: kind === 'listen' && anchor ? 'art' : 'text',
        },
      ])
    ) as Record<ProfileModeCardKind, ProfileCardAccentAssignment>
  );
}
