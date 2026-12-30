export const CHANGELOG_FALLBACK = '/images/changelog/sidebar-announcement.webp';

/** The daily lead owns the picture across web and feed consumers. */
const CHANGELOG_POST_HERO = {
  kind: 'image',
  src: CHANGELOG_FALLBACK,
  alt: '',
  objectFit: 'cover',
  objectPosition: 'center',
} as const;

export type CustomerChangelogHero = Readonly<
  { postId: string; src: string; alt: string } & Omit<
    typeof CHANGELOG_POST_HERO,
    'src' | 'alt'
  >
>;

/** Call only for a known published release (the post route already resolves it). */
export function resolveCustomerChangelogHero(
  postId: string,
  media?: { kind: string; src: string; alt: string } | null
): CustomerChangelogHero {
  const fallback = { postId, ...CHANGELOG_POST_HERO };
  return media?.kind === 'image' &&
    media.alt.trim() &&
    media.alt.length <= 200 &&
    /^\/images\/changelog\/[a-z0-9][a-z0-9/_-]*\.(?:png|jpg|webp|avif)$/.test(
      media.src
    ) &&
    media.src !== CHANGELOG_FALLBACK
    ? { ...fallback, src: media.src, alt: media.alt }
    : fallback;
}

export function isCustomerChangelogPostUrl(
  url: string,
  postId: string
): boolean {
  try {
    const parsed = new URL(url);
    return (
      ['https:', 'http:'].includes(parsed.protocol) &&
      parsed.pathname === `/changelog/${encodeURIComponent(postId)}` &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

/** Untrusted/legacy media must not erase the update or invent a replacement. */
export function parseCustomerChangelogHero(
  value: unknown,
  postId: string
): CustomerChangelogHero | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const hero = value as Record<string, unknown>;
  if (!postId || hero.postId !== postId) return null;
  if (typeof hero.src !== 'string' || typeof hero.alt !== 'string') return null;
  const expected = resolveCustomerChangelogHero(postId, {
    kind: 'image',
    src: hero.src,
    alt: hero.alt,
  });
  return Object.entries(expected).every(
    ([key, expectedValue]) => hero[key] === expectedValue
  )
    ? expected
    : null;
}
