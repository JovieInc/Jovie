/**
 * Provider ids that name the same brand as an existing glyph key. Presence
 * rows carry the provider id ("netease"); the glyph is keyed by its
 * simple-icons slug ("neteasemusic"). JOV-7140.
 */
const SOCIAL_ICON_KEY_ALIASES: Readonly<Record<string, string>> = {
  netease: 'neteasemusic',
  neteasecloudmusic: 'neteasemusic',
  amazon: 'amazonmusic',
};

/**
 * Lowercase a platform id/name and strip separators so registry ids
 * (`apple_music`), slugs (`apple-music`), and display names all resolve to
 * the same icon key.
 */
export function normalizeSocialIconKey(platform: string): string {
  const key = platform.toLowerCase().replaceAll(/[\s_-]+/g, '');
  return SOCIAL_ICON_KEY_ALIASES[key] ?? key;
}
