import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PRIVATE_LAUNCH_FIXTURE } from '@/lib/synthetic/private-launch-fixture';
import { getSignupWalkCountdown } from './signup-countdown';

const { select, where, limit, read } = vi.hoisted(() => ({
  select: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  read: vi.fn(),
}));
vi.mock('react', () => ({ cache: (fn: unknown) => fn }));
vi.mock('@/lib/db', () => ({ db: { select } }));
vi.mock('./data', () => ({
  creatorColumns: {},
  fetchContentBySlug: read,
  rehydrateContent: (row: unknown) => row,
}));

const handle = 'gpcount1234567890abcdef';
const creator = { id: 'test-creator' };
const single = {
  type: 'release',
  title: 'Album',
  slug: 'album',
  releaseTimeZone: 'UTC',
  releaseDate: new Date('2031-02-01'),
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2031-01-31'));
  vi.resetAllMocks();
  select.mockReturnValue({ from: () => ({ innerJoin: () => ({ where }) }) });
  where.mockReturnValue({ limit });
  limit.mockResolvedValue([creator]);
  read.mockResolvedValue(single);
});
afterEach(() => {
  vi.useRealTimers();
});

it('keeps the page until the artist reaches midnight', async () => {
  read.mockResolvedValue({ ...single, releaseTimeZone: 'America/Los_Angeles' });
  vi.setSystemTime(new Date('2031-02-01T07:59Z'));
  expect(await getSignupWalkCountdown(handle, 'album')).not.toBeNull();
  vi.setSystemTime(new Date('2031-02-01T08:00Z'));
  expect(await getSignupWalkCountdown(handle, 'album')).toBeNull();
});

it('requires an active public signup walk again after a successful read', async () => {
  expect(await getSignupWalkCountdown(handle, 'album')).toEqual({
    creator,
    content: single,
  });
  expect(read).toHaveBeenCalledWith(creator.id, 'album');
  const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
  expect(query.params).toEqual(expect.arrayContaining([handle, true]));
  expect(query.sql).toContain('is_public');
  expect(query.sql).toContain("l.owner = 'signup-admission'");
  expect(query.sql).toContain('l.expires_at');
  expect(query.sql).toContain('l.released_at is null');
  limit.mockResolvedValue([]);
  expect(await getSignupWalkCountdown(handle, 'album')).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});
it('rejects the private launch fixture even if a handle was reused', async () => {
  limit.mockResolvedValue([{ id: PRIVATE_LAUNCH_FIXTURE.profileId }]);
  expect(await getSignupWalkCountdown(handle, 'album')).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
it.each([
  null,
  { ...single, type: 'track' },
  { ...single, slug: 'other' },
  { ...single, releaseDate: null },
  { ...single, releaseDate: new Date('2031-01-31') },
])('rejects unavailable, unrelated or released content %#', async row => {
  read.mockResolvedValue(row);
  expect(await getSignupWalkCountdown(handle, 'album')).toBeNull();
});
