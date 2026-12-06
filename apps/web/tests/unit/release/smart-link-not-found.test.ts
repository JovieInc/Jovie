import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileAliasResolverPage from '@/app/[username]/[...slug]/page';
import SmartLinkPage from '@/app/[username]/[slug]/page';
import PublicNotFound from '@/app/[username]/not-found';

const { getCreatorByUsername } = vi.hoisted(() => ({
  getCreatorByUsername: vi.fn(),
}));

vi.mock('@/app/[username]/[slug]/_lib/data', () => ({
  getCreatorByUsername,
  getContentBySlug: vi.fn().mockResolvedValue(null),
  getUnpublishedReleasePresence: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/discography/slug', () => ({
  findRedirectByOldSlug: vi.fn().mockResolvedValue(null),
}));

describe('smart-link 404 responses', () => {
  beforeEach(() => {
    getCreatorByUsername.mockReset();
    getCreatorByUsername.mockImplementation(async (username: string) =>
      username === 'dualipa'
        ? { id: 'creator-1', usernameNormalized: username }
        : null
    );
  });

  it.each([
    { username: 'dualipa', slug: '' },
    { username: 'missing-artist', slug: 'missing-song' },
    { username: 'dualipa', slug: 'missing-song' },
  ])(
    'returns the public 404 for $username/$slug',
    async ({ username, slug }) => {
      const page = await SmartLinkPage({
        params: Promise.resolve({ username, slug }),
      });

      expect(page).toMatchObject({
        props: { fallback: { type: PublicNotFound } },
      });
    }
  );

  it('returns the public 404 for an alias whose profile is missing', async () => {
    const page = await ProfileAliasResolverPage({
      params: Promise.resolve({
        username: 'missing-artist',
        slug: ['listen', '__profile-mode-alias', 'resolve'],
      }),
    });

    expect(page).toMatchObject({
      props: { fallback: { type: PublicNotFound } },
    });
    expect(getCreatorByUsername).toHaveBeenCalledWith('missing-artist');
  });
});
