import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  avatarColor,
  avatarPixels,
  hasAvatarName,
  hashId,
  LIGHT_AVATAR_HUES,
  lightAvatar,
} from './light-avatar';
import vectors from './light-avatar.vectors.json';
import { AVATAR_REST } from './muted-until-hover';

describe('light avatar', () => {
  it.each(vectors.people)('matches $id', ({ id, hash, hue, tones }) => {
    expect(hashId(id)).toBe(hash);
    const picture = lightAvatar(id);
    expect(picture.hue).toBe(hue);
    vectors.points.forEach(([x, y], i) =>
      expect(Math.abs(picture.tone(x, y) - tones[i])).toBeLessThan(1e-5)
    );
  });
  it('anchors each ramp at its design token', () => {
    const css = readFileSync('../../apps/web/styles/design-system.css', 'utf8');
    for (const hue of LIGHT_AVATAR_HUES) {
      const hex = Buffer.from(avatarColor(hue, 0.74)).toString('hex');
      expect(css).toContain('--color-accent-' + hue + ': #' + hex + ';');
    }
  });
  it.each([
    'Visitor',
    'Subscriber',
    'Promo Subscriber',
    'Email Subscriber',
    'SMS Subscriber',
    'Customer',
    'Spotify Listener',
    'anonymous user',
    '@handle',
    'mail@example.test',
    '+1 555 1234',
    '?',
  ])('suppresses %s', name => expect(hasAvatarName(name)).toBe(false));
  it('reuses the same raster for repeated requests and evicts old entries', () => {
    const first = avatarPixels('first', 64, false);
    expect(avatarPixels('first', 64, false)).toBe(first);
    for (let i = 0; i < 256; i++) avatarPixels(String(i), 4, false);
    expect(avatarPixels('first', 64, false)).not.toBe(first);
  });
  it('keeps white initials legible across 300 people in both themes at rest and lit', () => {
    const linear = Array.from({ length: 256 }, (_, i) =>
      i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4
    );
    const modes = [
      { opacity: 1, saturation: 1, background: 255 },
      { ...AVATAR_REST.light, background: 255 },
      { ...AVATAR_REST.dark, background: 32 },
    ];
    const min = [21, 21, 21];
    for (let i = 0; i < 300; i++) {
      const pixels = avatarPixels('synthetic-' + i, 64, true);
      for (let y = 12; y < 52; y++)
        for (let x = 12; x < 52; x++) {
          if ((x - 31.5) ** 2 + (y - 31.5) ** 2 > (32 * 0.62) ** 2) continue;
          const p = 4 * (y * 64 + x);
          const r = pixels[p],
            g = pixels[p + 1],
            b = pixels[p + 2];
          const gray = 0.213 * r + 0.715 * g + 0.072 * b;
          modes.forEach(({ opacity, saturation, background }, j) => {
            const channel = (v: number) =>
              linear[
                Math.round(
                  background * (1 - opacity) +
                    opacity * (gray + saturation * (v - gray))
                )
              ];
            const luminance =
              0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
            min[j] = Math.min(min[j], 1.05 / (0.05 + luminance));
          });
        }
    }
    for (const ratio of min) expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
