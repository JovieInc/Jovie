import { expect, it, vi } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { withVisitorLinks } from './visitor-links.server';

const where = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ leftJoin: () => ({ where }) }) }) },
}));
const handle = 'paper-satellites';
const row = {
  id: 'paper',
  usernameNormalized: handle,
  isPublic: true,
  releaseId: 'ferry',
  slug: 'night-ferry',
};
const release = {
  id: 'ferry',
  slug: 'night-ferry',
  status: 'released',
  releaseDate: '2020-01-01',
  artworkUrl: 'cover.jpg',
  providers: [{ url: 'https://example.org/ferry' }],
} as ReleaseViewModel;
it('matches the live profile and eligible slug even when the catalog is cached', async () => {
  expect(await withVisitorLinks([], row.id, handle)).toEqual([]);
  expect(where).not.toHaveBeenCalled();
  for (const record of [
    row,
    { ...row, isPublic: false },
    { ...row, usernameNormalized: 'renamed' },
    { ...row, slug: 'changed' },
    null,
  ]) {
    where.mockResolvedValueOnce(record ? [record] : []);
    const [first, unpublished] = await withVisitorLinks(
      [release, { ...release, id: 'draft' }],
      row.id,
      handle
    );
    expect(first?.isPublicLink).toBe(record === row);
    expect(unpublished?.isPublicLink).toBe(false);
    expect(unpublished?.visitorBlocker?.message).toContain('private');
  }
});
