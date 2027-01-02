import { describe, expect, it } from 'vitest';
import { loopIdFromFirstTouch } from '@/lib/growth/loop-attribution';

const registered = new Set([
  'via-jovie-footer',
  'seo-gsc-pages',
  'artist-referral',
]);

describe('loopIdFromFirstTouch (app)', () => {
  it('resolves campaign to a registered loop id', () => {
    expect(
      loopIdFromFirstTouch(
        { campaign: 'artist-referral', source: 'referral', medium: 'code' },
        registered
      )
    ).toBe('artist-referral');
  });

  it('attributes organic Google search to seo-gsc-pages', () => {
    expect(
      loopIdFromFirstTouch({ source: 'google', medium: 'organic' }, registered)
    ).toBe('seo-gsc-pages');
  });

  it('attributes SEO landing routeKind to seo-gsc-pages', () => {
    expect(
      loopIdFromFirstTouch({ routeKind: 'artist-profiles' }, registered)
    ).toBe('seo-gsc-pages');
  });
});
