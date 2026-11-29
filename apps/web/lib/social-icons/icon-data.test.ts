import { describe, expect, it } from 'vitest';
import { normalizeSocialIconKey, SOCIAL_ICON_DATA } from './icon-data';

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
    expect(SOCIAL_ICON_DATA[normalizeSocialIconKey('amazon')]).toBeUndefined();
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
