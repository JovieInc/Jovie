import { afterEach, expect, it, vi } from 'vitest';
import {
  applyCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';
import { consumeWorkTask, openWorkTask } from './work-draft';

afterEach(() => resetCacheIsolationForTests());
it('hands off only the current artist’s draft once without saving or putting text in the URL', () => {
  const router = { push: vi.fn() };
  const draft = { title: 'Paper Satellites', releaseId: 'release-1' };
  applyCacheScope({
    userId: 'user',
    profileId: 'artist',
    sessionId: 'session',
    ready: true,
  });
  expect(openWorkTask(draft, 'artist', router)).toBe(true);
  expect(router.push).toHaveBeenCalledWith('/app/tasks');
  expect(consumeWorkTask('artist')).toEqual(draft);
  expect(consumeWorkTask('artist')).toBeUndefined();
  openWorkTask(draft, 'artist', router);
  applyCacheScope({ profileId: 'other' });
  expect(consumeWorkTask('other')).toBeUndefined();
  expect(openWorkTask(draft, 'artist', router)).toBe(false);
});
