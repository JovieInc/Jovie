/**
 * /smart-links hero (JOV-7579).
 *
 * Both navigation variants lead with the certified music use case. The generic
 * navigation flag still selects the supporting copy below the heading.
 */
const SMART_LINKS_RELEASE_HEADLINE =
  'One link for your release, wherever listeners stream.';

export const SMART_LINKS_HERO_COPY = {
  current: {
    title: SMART_LINKS_RELEASE_HEADLINE,
    intro:
      'Visitors pick where to listen once. Every release you share after that opens there.',
    howTitle: 'Choose Your Sound. Once.',
    stepTitles: ['Land on the release', 'Choose once', 'Come back already set'],
    ctaTitle: 'Make Every Link Sing.',
    ctaBody:
      'Give every release a home that takes visitors to their chosen music app.',
  },
  generic: {
    title: SMART_LINKS_RELEASE_HEADLINE,
    intro:
      'Share a release. People pick where to listen once, and every link after that opens there.',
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
