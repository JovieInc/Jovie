import { describe, expect, it } from 'vitest';
import { resolveVerifiedProfileBanner } from './profile-desktop-banner';

describe('resolveVerifiedProfileBanner', () => {
  it('accepts a real wide banner', () => {
    expect(
      resolveVerifiedProfileBanner({ url: '/b.webp', width: 2400, height: 800 })
    ).toEqual({ url: '/b.webp', width: 2400, height: 800 });
  });

  it('rejects a portrait or square photo posing as a banner', () => {
    for (const [width, height] of [
      [1200, 1600],
      [2000, 2000],
      [2400, 1200],
    ]) {
      expect(
        resolveVerifiedProfileBanner({ url: '/p.jpg', width, height })
      ).toBeNull();
    }
  });

  it('rejects a low-resolution or dimensionless banner', () => {
    expect(
      resolveVerifiedProfileBanner({ url: '/s.jpg', width: 1200, height: 300 })
    ).toBeNull();
    expect(
      resolveVerifiedProfileBanner({ url: '/s.jpg', width: 2400, height: 0 })
    ).toBeNull();
    expect(
      resolveVerifiedProfileBanner({ url: ' ', width: 2400, height: 800 })
    ).toBeNull();
    expect(resolveVerifiedProfileBanner(null)).toBeNull();
  });
});
