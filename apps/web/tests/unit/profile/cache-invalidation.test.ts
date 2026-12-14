/**
 * Unit tests for profile cache invalidation.
 *
 * Tests the cache invalidation logic that runs after profile mutations:
 * - invalidateProfileCache
 * - invalidateUsernameChange
 * - invalidateSocialLinksCache
 * - invalidateAvatarCache
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRevalidatePath = vi.hoisted(() => vi.fn());
const mockRevalidateTag = vi.hoisted(() => vi.fn());
const mockInvalidateProfileEdgeCache = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
const mockInvalidateHandleCache = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
  revalidateTag: mockRevalidateTag,
}));

vi.mock('@/lib/services/profile/queries', () => ({
  invalidateProfileEdgeCache: mockInvalidateProfileEdgeCache,
}));

vi.mock('@/lib/onboarding/handle-availability-cache', () => ({
  invalidateHandleCache: mockInvalidateHandleCache,
}));

vi.mock('@/lib/cache/tags', () => ({
  CACHE_TAGS: {
    DASHBOARD_DATA: 'dashboard-data',
    PUBLIC_PROFILE: 'profiles-all',
    SITEMAP_CATALOG: 'sitemap-catalog',
  },
  createProfileTag: (username: string) => `profile:${username}`,
}));

describe('Profile Cache Invalidation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('invalidateProfileCache', () => {
    it('invalidates dashboard and profile caches', async () => {
      const { invalidateProfileCache } = await import('@/lib/cache/profile');
      await invalidateProfileCache('testartist');

      expect(mockRevalidateTag).toHaveBeenCalledWith('dashboard-data', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith(
        'profile:testartist',
        'max'
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/testartist');
      // Per-handle tag only: one artist's edit must not evict every profile.
      expect(mockRevalidateTag).not.toHaveBeenCalledWith(
        'profiles-all',
        expect.anything()
      );
      expect(mockInvalidateProfileEdgeCache).toHaveBeenCalledWith('testartist');
    });

    it('also invalidates old path on username change', async () => {
      const { invalidateProfileCache } = await import('@/lib/cache/profile');
      await invalidateProfileCache('newname', 'oldname');

      // Should invalidate both old and new paths
      expect(mockRevalidatePath).toHaveBeenCalledWith('/newname');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/oldname');
      expect(mockRevalidateTag).toHaveBeenCalledWith('profile:oldname', 'max');
      expect(mockInvalidateProfileEdgeCache).toHaveBeenCalledWith('oldname');
    });

    it('handles null username gracefully', async () => {
      const { invalidateProfileCache } = await import('@/lib/cache/profile');
      await invalidateProfileCache(null);

      // Should still invalidate dashboard
      expect(mockRevalidateTag).toHaveBeenCalledWith('dashboard-data', 'max');
      // Should NOT try to invalidate profile-specific paths
      expect(mockRevalidatePath).not.toHaveBeenCalledWith('/null');
    });

    it('invalidates dashboard paths', async () => {
      const { invalidateProfileCache } = await import('@/lib/cache/profile');
      await invalidateProfileCache('testartist');

      expect(mockRevalidatePath).toHaveBeenCalledWith('/app');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/chat');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/settings');
    });
  });

  describe('invalidateUsernameChange', () => {
    it('invalidates both old and new username caches', async () => {
      const { invalidateUsernameChange } = await import('@/lib/cache/profile');
      await invalidateUsernameChange('newartist', 'oldartist');

      expect(mockRevalidatePath).toHaveBeenCalledWith('/newartist');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/oldartist');
      expect(mockInvalidateProfileEdgeCache).toHaveBeenCalledWith('newartist');
      expect(mockInvalidateProfileEdgeCache).toHaveBeenCalledWith('oldartist');
    });

    it('leaves the homepage cache alone', async () => {
      const { invalidateUsernameChange } = await import('@/lib/cache/profile');
      await invalidateUsernameChange('newartist', 'oldartist');

      expect(mockRevalidatePath).not.toHaveBeenCalledWith('/');
    });

    it('invalidates old and new handle-availability Redis keys', async () => {
      const { invalidateUsernameChange } = await import('@/lib/cache/profile');
      await invalidateUsernameChange('newartist', 'oldartist');

      expect(mockInvalidateHandleCache).toHaveBeenCalledTimes(2);
      expect(mockInvalidateHandleCache).toHaveBeenNthCalledWith(1, 'newartist');
      expect(mockInvalidateHandleCache).toHaveBeenNthCalledWith(2, 'oldartist');
    });
  });

  describe('invalidateSocialLinksCache', () => {
    it('invalidates the profile after a social links edit', async () => {
      const { invalidateSocialLinksCache } = await import(
        '@/lib/cache/profile'
      );
      await invalidateSocialLinksCache('profile-123', 'testartist');

      expect(mockRevalidateTag).toHaveBeenCalledWith(
        'profile:testartist',
        'max'
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/testartist');
    });

    it('invalidates dashboard chat surfaces', async () => {
      const { invalidateSocialLinksCache } = await import(
        '@/lib/cache/profile'
      );
      await invalidateSocialLinksCache('profile-123', 'testartist');

      expect(mockRevalidatePath).toHaveBeenCalledWith('/app');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/chat');
    });
  });

  describe('invalidateAvatarCache', () => {
    it('invalidates the profile after an avatar edit', async () => {
      const { invalidateAvatarCache } = await import('@/lib/cache/profile');
      await invalidateAvatarCache('user-123', 'testartist');

      expect(mockRevalidateTag).toHaveBeenCalledWith(
        'profile:testartist',
        'max'
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/testartist');
    });

    it('handles missing username gracefully', async () => {
      const { invalidateAvatarCache } = await import('@/lib/cache/profile');
      await invalidateAvatarCache('user-123');
      expect(mockRevalidateTag).toHaveBeenCalledWith('dashboard-data', 'max');

      expect(mockRevalidateTag).toHaveBeenCalledExactlyOnceWith(
        'dashboard-data',
        'max'
      );
    });

    it('invalidates the chat shell surfaces', async () => {
      const { invalidateAvatarCache } = await import('@/lib/cache/profile');
      await invalidateAvatarCache('user-123', 'testartist');

      expect(mockRevalidatePath).toHaveBeenCalledWith('/app');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/chat');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/settings');
    });
  });
});
