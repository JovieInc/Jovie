import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateImageHash, versionImageUrl } from '@/lib/images/versioning';

const AVATAR =
  'https://abc123.public.blob.vercel-storage.com/avatars/artist.webp';

describe('image URL versioning', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives a version that does not read the clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const first = versionImageUrl(AVATAR);
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
    const second = versionImageUrl(AVATAR);

    expect(second).toBe(first);
  });

  it('hashes the URL only, so distinct URLs stay distinct', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const a = generateImageHash(AVATAR);
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));

    expect(generateImageHash(AVATAR)).toBe(a);
    expect(generateImageHash(`${AVATAR}?rev=2`)).not.toBe(a);
  });

  it('keeps an explicit content version when a caller has one', () => {
    expect(versionImageUrl(AVATAR, 'rev2')).toBe(`${AVATAR}?v=rev2`);
    expect(versionImageUrl(`${AVATAR}?rev=2`, 'rev3')).toBe(
      `${AVATAR}?rev=2&v=rev3`
    );
  });

  it('leaves local assets and query-hostile CDNs untouched', () => {
    expect(versionImageUrl('/avatars/default-user.png')).toBe(
      '/avatars/default-user.png'
    );
    expect(versionImageUrl('https://i.scdn.co/image/abc')).toBe(
      'https://i.scdn.co/image/abc'
    );
  });
});
