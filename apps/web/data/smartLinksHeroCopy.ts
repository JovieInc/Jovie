/**
 * /smart-links hero (JOV-7579).
 *
 * Both navigation variants use the approved release line as supporting copy.
 * Smart links are certified for music only.
 */
const SMART_LINKS_RELEASE_LINE =
  'One link for your release, wherever listeners stream.';

export const SMART_LINKS_HERO_COPY = {
  current: {
    title: 'One Link. Their Music App.',
    intro: SMART_LINKS_RELEASE_LINE,
    ctaTitle: 'Make Every Link Sing.',
    ctaBody:
      'Give every release a home that takes visitors to their chosen music app.',
  },
  generic: {
    title: 'Share your work with one link.',
    intro: SMART_LINKS_RELEASE_LINE,
    ctaTitle: 'Create a smart link.',
    ctaBody:
      'Give everything you share a home that opens where your audience already is.',
  },
} as const;

export function getSmartLinksHeroCopy(genericCreatorNav: boolean): {
  readonly title: string;
  readonly intro: string;
  readonly ctaTitle: string;
  readonly ctaBody: string;
} {
  return genericCreatorNav
    ? SMART_LINKS_HERO_COPY.generic
    : SMART_LINKS_HERO_COPY.current;
}
