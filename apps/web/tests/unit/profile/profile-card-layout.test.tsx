import { describe, expect, it } from 'vitest';
import {
  profileCardLayout,
  resolveCardAvatarUrl,
  truncateText,
} from '@/lib/profile/profile-card-layout';

function findImgSrcs(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(findImgSrcs);
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  const own = el.type === 'img' ? [String(el.props?.src)] : [];
  return [...own, ...findImgSrcs(el.props?.children)];
}

// Satori calls .trim() on every style value, so an undefined value crashes rendering.
function findUndefinedStyleKeys(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(findUndefinedStyleKeys);
  const el = node as { props?: Record<string, unknown> };
  const style = (el.props?.style ?? {}) as Record<string, unknown>;
  const own = Object.keys(style).filter(key => style[key] === undefined);
  return [...own, ...findUndefinedStyleKeys(el.props?.children)];
}

describe('truncateText', () => {
  it('returns string unchanged when within limit', () => {
    expect(truncateText('hello', 10)).toBe('hello');
  });

  it('truncates with ellipsis when over limit', () => {
    expect(truncateText('a very long name here', 10)).toBe('a very lo…');
  });
});

describe('resolveCardAvatarUrl', () => {
  it('keeps absolute http(s) URLs', () => {
    expect(resolveCardAvatarUrl('https://cdn.example.com/a.png')).toBe(
      'https://cdn.example.com/a.png'
    );
    expect(resolveCardAvatarUrl('http://cdn.example.com/a.png')).toBe(
      'http://cdn.example.com/a.png'
    );
  });

  it('rejects relative, protocol-relative and empty values', () => {
    expect(resolveCardAvatarUrl('/avatars/default-user.png')).toBeNull();
    expect(resolveCardAvatarUrl('//cdn.example.com/a.png')).toBeNull();
    expect(resolveCardAvatarUrl('')).toBeNull();
    expect(resolveCardAvatarUrl(null)).toBeNull();
  });
});

describe('profileCardLayout', () => {
  const baseData = {
    artistName: 'Test Artist',
    username: 'testartist',
    avatarUrl: 'https://example.com/avatar.jpg',
    genreTags: ['indie rock', 'alternative'],
    isPublic: true,
  };

  it('returns JSX for feed size (1080x1080)', () => {
    const result = profileCardLayout(baseData, { width: 1080, height: 1080 });
    expect(result).toBeTruthy();
    expect(result.props).toBeDefined();
  });

  it('returns JSX for story size (1080x1920)', () => {
    const result = profileCardLayout(baseData, { width: 1080, height: 1920 });
    expect(result).toBeTruthy();
    expect(result.props).toBeDefined();
  });

  it('returns JSX for OG size (1200x630)', () => {
    const result = profileCardLayout(baseData, { width: 1200, height: 630 });
    expect(result).toBeTruthy();
    expect(result.props).toBeDefined();
  });

  it.each([
    { width: 1080, height: 1080 },
    { width: 1080, height: 1920 },
    { width: 1200, height: 630 },
  ])('emits no undefined style values at %o', size => {
    expect(findUndefinedStyleKeys(profileCardLayout(baseData, size))).toEqual(
      []
    );
  });

  it('handles missing avatar with letter fallback', () => {
    const noAvatar = { ...baseData, avatarUrl: null };
    const result = profileCardLayout(noAvatar, { width: 1080, height: 1080 });
    expect(result).toBeTruthy();
  });

  it('renders an img for absolute avatar URLs', () => {
    const result = profileCardLayout(baseData, { width: 1080, height: 1080 });
    expect(findImgSrcs(result)).toEqual(['https://example.com/avatar.jpg']);
  });

  it('falls back to the letter avatar for relative avatar paths', () => {
    const relative = { ...baseData, avatarUrl: '/avatars/default-user.png' };
    const result = profileCardLayout(relative, { width: 1080, height: 1080 });
    expect(findImgSrcs(result)).toEqual([]);
  });

  it('does not render the avatar for non-public profiles', () => {
    const hidden = { ...baseData, isPublic: false };
    const result = profileCardLayout(hidden, { width: 1080, height: 1080 });
    expect(findImgSrcs(result)).toEqual([]);
  });

  it('handles long name with truncation', () => {
    const longName = {
      ...baseData,
      artistName: 'A Very Long Artist Name That Exceeds Thirty Two Characters',
    };
    const result = profileCardLayout(longName, { width: 1080, height: 1080 });
    expect(result).toBeTruthy();
  });

  it('handles empty genres with fallback', () => {
    const noGenres = { ...baseData, genreTags: [] };
    const result = profileCardLayout(noGenres, { width: 1080, height: 1080 });
    expect(result).toBeTruthy();
  });
});
