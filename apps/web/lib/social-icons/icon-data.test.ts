import { describe, expect, it } from 'vitest';
import { jovieMarkAtSize } from '@/lib/brand/tokens';
import {
  normalizeSocialIconKey,
  PLATFORMS_WITHOUT_PUBLISHED_GLYPH,
  SOCIAL_ICON_DATA,
} from './icon-data';
import { getSocialIconRowMark, shouldUseSocialIconRowMark } from './row-mark';

// Keys that intentionally share one brand's glyph (legacy ids and slugs).
const ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['x', 'twitter'],
  ['youtubemusic', 'youtube_music'],
  ['applemusic', 'apple', 'apple_music'],
  ['line', 'linemusic'],
  ['email', 'mail'],
];

function aliasGroupOf(key: string): readonly string[] | undefined {
  return ALIAS_GROUPS.find(group => group.includes(key));
}

describe('social icon data (JOV-7140)', () => {
  it('never gives two different brands the same glyph', () => {
    const byPath = new Map<string, string[]>();
    for (const [key, entry] of Object.entries(SOCIAL_ICON_DATA)) {
      byPath.set(entry.path, [...(byPath.get(entry.path) ?? []), key]);
    }
    for (const keys of byPath.values()) {
      if (keys.length < 2) continue;
      const group = aliasGroupOf(keys[0] ?? '');
      expect(
        group && keys.every(key => group.includes(key)),
        `glyph shared by ${keys.join(', ')}`
      ).toBe(true);
    }
  });

  it('keeps known-wrong glyphs out until an official mark is sourced', () => {
    // Dogfood 2026-11-29: "qobuz" carried Amazon Music's wordmark and
    // "amazon" a malformed path. A wrong logo is worse than a monogram.
    expect(SOCIAL_ICON_DATA[normalizeSocialIconKey('qobuz')]).toBeUndefined();
    expect(SOCIAL_ICON_DATA.amazon).toBeUndefined();
  });

  it('draws Amazon rows with the Amazon Music glyph', () => {
    expect(normalizeSocialIconKey('amazon')).toBe('amazonmusic');
    expect(SOCIAL_ICON_DATA[normalizeSocialIconKey('amazon')]).toBe(
      SOCIAL_ICON_DATA.amazonmusic
    );
  });

  it('draws Jovie, Shazam and Songkick rows with their own marks', () => {
    expect(jovieMarkAtSize(24).viewBox).toBe('0 0 24 24');
    expect(SOCIAL_ICON_DATA.jovie?.path).toBe(jovieMarkAtSize(24).d);
    expect(SOCIAL_ICON_DATA.shazam?.hex).toBe('0088FF');
    expect(SOCIAL_ICON_DATA.songkick?.hex).toBe('F80046');
  });

  it('lists only platforms that really have no glyph as monogram by design', () => {
    for (const key of PLATFORMS_WITHOUT_PUBLISHED_GLYPH) {
      expect(SOCIAL_ICON_DATA[key], key).toBeUndefined();
      expect(normalizeSocialIconKey(key)).toBe(key);
    }
  });

  it('exposes a cropped Venmo row mark for Presence table scale', () => {
    expect(shouldUseSocialIconRowMark('venmo')).toBe(true);
    expect(getSocialIconRowMark('Venmo')).toMatchObject({
      hex: '008CFF',
      viewBox: '0 8 4.2 7',
    });
  });

  it('resolves Presence provider ids to their brand glyph', () => {
    expect(SOCIAL_ICON_DATA[normalizeSocialIconKey('netease')]).toBe(
      SOCIAL_ICON_DATA.neteasemusic
    );
    expect(SOCIAL_ICON_DATA[normalizeSocialIconKey('genius')]).toBeDefined();
    expect(
      SOCIAL_ICON_DATA[normalizeSocialIconKey('amazon_music')]
    ).toBeDefined();
  });
});
