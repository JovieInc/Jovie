import { describe, expect, it } from 'vitest';
import { getSmartLinksHeroCopy } from './smartLinksHeroCopy';

describe('smart links hero copy', () => {
  it('uses the approved release headline with music navigation', () => {
    expect(getSmartLinksHeroCopy(false)).toEqual({
      title: 'One link for your release, wherever listeners stream.',
      intro:
        'Visitors pick where to listen once. Every release you share after that opens there.',
      howTitle: 'Choose Your Sound. Once.',
      stepTitles: [
        'Land on the release',
        'Choose once',
        'Come back already set',
      ],
      ctaTitle: 'Make Every Link Sing.',
      ctaBody:
        'Give every release a home that takes visitors to their chosen music app.',
    });
  });

  it('frames a release as the worked example when generic creator nav is on', () => {
    const hero = getSmartLinksHeroCopy(true);
    expect(hero).toEqual({
      title: 'One link for your release, wherever listeners stream.',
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
    });
    expect(hero.title).not.toMatch(/\b(?:fans|visitors|followers)\b/iu);
    expect(hero.intro).not.toMatch(/\b(?:fans|visitors|followers)\b/iu);
  });
});
