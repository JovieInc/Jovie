import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesheetPath = 'components/marketing/MarketingStory.css';
const heroPath =
  'components/marketing/artist-notifications/ArtistNotificationsHero.tsx';

describe('recipe.feature artist notifications responsive title contract', () => {
  const stylesheet = readFileSync(resolve(stylesheetPath), 'utf8');
  const hero = readFileSync(resolve(heroPath), 'utf8');

  it('uses balanced, unclamped story typography above the centered proof', () => {
    expect(hero).toContain('story-feature-hero an-story-hero');
    expect(hero).toContain('<MarketingWords');
    const headings = stylesheet.match(
      /\.story-words :is\(h1, h2\) \{[^}]+\}/
    )?.[0];
    expect(headings).toContain('text-wrap: balance');
    expect(headings).toContain('overflow-wrap: anywhere');
    expect(headings).not.toMatch(/line-clamp|white-space: nowrap/);
  });

  it('sets a compact mobile measure without hiding wrapped lines', () => {
    const media = stylesheet.split('@media (max-width: 700px)')[1];
    const mobileTitle = media?.match(/\.story-words h1 \{[^}]+\}/)?.[0];
    expect(mobileTitle).toContain('font-size: 38px');
    expect(mobileTitle).toContain('line-height: 41px');
    expect(mobileTitle).not.toMatch(/line-clamp|overflow: hidden|max-height/);
  });
});
