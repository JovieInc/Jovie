import { describe, expect, it } from 'vitest';
import {
  HOMEPAGE_ROUND2_COPY,
  HOMEPAGE_ROUND2_HEADLINE_BREAKS,
} from './homepageRound2Copy';

describe('homepageRound2Copy', () => {
  it('uses launch language and two-line headline breaks', () => {
    expect(HOMEPAGE_ROUND2_COPY.everyAsset.headline).toContain('launch');
    expect(
      HOMEPAGE_ROUND2_COPY.everyAsset.headline.toLowerCase()
    ).not.toContain('drop');
    expect(HOMEPAGE_ROUND2_HEADLINE_BREAKS).toHaveProperty(
      HOMEPAGE_ROUND2_COPY.askJovie.headline
    );
    expect(Object.keys(HOMEPAGE_ROUND2_HEADLINE_BREAKS)).toHaveLength(4);
  });
});
