import { describe, expect, it } from 'vitest';
import { formatArtistProfilesHeroHeadline } from '@/lib/marketing/positioning-hero.server';

describe('formatArtistProfilesHeroHeadline', () => {
  it('balances the control one-liner for a two-line marketing clamp', () => {
    expect(
      formatArtistProfilesHeroHeadline(
        'Artist profiles that turn each release into fans'
      )
    ).toBe('Artist profiles that turn\neach release into\u00a0fans');
  });
});
