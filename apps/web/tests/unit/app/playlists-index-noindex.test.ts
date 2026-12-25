import { describe, expect, it, vi } from 'vitest';

const { orderBy } = vi.hoisted(() => ({ orderBy: vi.fn() }));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ orderBy }) }) }),
  },
}));
vi.mock('@/lib/env-server', () => ({
  env: { DATABASE_URL: 'postgres://localhost/test' },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
}));

describe('/playlists index', () => {
  it('keeps the shared noindex policy (JOV-7602)', async () => {
    const [{ metadata }, { NOINDEX_ROBOTS }] = await Promise.all([
      import('../../../app/(dynamic)/playlists/page'),
      import('@/lib/seo/noindex-metadata'),
    ]);
    expect(metadata.robots).toBe(NOINDEX_ROBOTS);
  });

  it('does not cache a database outage as an empty catalog', async () => {
    const { default: PlaylistsIndexPage } = await import(
      '../../../app/(dynamic)/playlists/page'
    );
    orderBy.mockRejectedValueOnce(new Error('unavailable'));
    await expect(PlaylistsIndexPage()).rejects.toThrow('unavailable');
  });

  it('returns not found until a published playlist is available', async () => {
    const { default: PlaylistsIndexPage } = await import(
      '../../../app/(dynamic)/playlists/page'
    );
    orderBy.mockResolvedValueOnce([]);
    await expect(PlaylistsIndexPage()).rejects.toThrow('not found');
    orderBy.mockResolvedValueOnce([
      {
        slug: 'first-mix',
        title: 'First Mix',
        trackCount: 1,
        coverImageUrl: null,
      },
    ]);
    const tree = JSON.stringify(await PlaylistsIndexPage());
    expect(tree).toContain('first-mix');
    expect(tree).not.toMatch(
      /coming soon|dropping soon|No playlists published yet/i
    );
  });
});
