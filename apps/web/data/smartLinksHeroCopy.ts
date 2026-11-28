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
    howTitle: 'Choose Your Sound. Once.',
    stepTitles: ['Land on the release', 'Choose once', 'Come back already set'],
    ctaTitle: 'Make Every Link Sing.',
    ctaBody:
      'Give every release a home that takes visitors to their chosen music app.',
  },
  generic: {
    title: 'Share your work with one link.',
    intro: SMART_LINKS_RELEASE_LINE,
    howTitle: 'One link, three beats.',
    stepTitles: [
      'Land on the work',
      'Choose an app once',
      'Come back already set',
    ],
    ctaTitle: 'Create a smart link.',
    ctaBody:
      'Give everything you share a home that opens where your audience already is.',
  },
} as const;

export function getSmartLinksHeroCopy(genericCreatorNav: boolean): {
  readonly title: string;
  readonly intro: string;
  readonly howTitle: string;
  readonly stepTitles: readonly [string, string, string];
  readonly ctaTitle: string;
  readonly ctaBody: string;
} {
  return genericCreatorNav
    ? SMART_LINKS_HERO_COPY.generic
    : SMART_LINKS_HERO_COPY.current;
}
