import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAvatarUpload } from '@/components/hooks/useAvatarUpload';
import type { Artist } from '@/types/db';

import { useSettingsProfile } from './useSettingsProfile';

const mockSaveProfile = vi.fn();
const mockUploadAvatar = vi.fn();
const mockUpdateProfile = vi.fn();
const mockOnRefresh = vi.fn();
const mockOnArtistUpdate = vi.fn();

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
  }),
}));

vi.mock('@/lib/queries', () => ({
  useProfileSaveMutation: () => ({
    mutateAsync: mockSaveProfile,
  }),
  useUserAvatarMutation: () => ({
    mutateAsync: mockUploadAvatar,
  }),
  useProfileMutation: () => ({
    mutateAsync: mockUpdateProfile,
  }),
}));

function makeArtist(overrides: Partial<Artist> = {}): Artist {
  return {
    id: 'artist-a',
    owner_user_id: 'user-1',
    handle: 'alice',
    spotify_id: '',
    name: 'Alice',
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: '2026-01-01T00:00:00.000Z',
    location: 'NYC',
    hometown: 'Boston',
    career_highlights: 'sold out',
    target_playlists: ['rapcaviar'],
    ...overrides,
  };
}

describe('useSettingsProfile autosave binding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUploadAvatar.mockResolvedValue('https://example.com/new-avatar.jpg');
    mockUpdateProfile.mockResolvedValue({
      profile: { avatarUrl: 'https://example.com/new-avatar.jpg' },
    });
    mockSaveProfile.mockResolvedValue({
      profile: {
        username: 'alice',
        displayName: 'Alice Updated',
        location: 'NYC',
        settings: { hometown: 'Boston' },
      },
    });
  });

  it('does not write profile A edits through profile B after a switch', async () => {
    const artistA = makeArtist();
    const artistB = makeArtist({
      id: 'artist-b',
      handle: 'bob',
      name: 'Bob',
    });
    const { result, rerender } = renderHook(
      ({ artist }) =>
        useSettingsProfile({
          artist,
          onArtistUpdate: mockOnArtistUpdate,
          onRefresh: mockOnRefresh,
        }),
      { initialProps: { artist: artistA } }
    );

    act(() => {
      result.current.saveProfile({
        displayName: 'Alice Draft',
        username: 'alice',
        location: 'NYC',
        hometown: 'Boston',
        careerHighlights: 'sold out',
        targetPlaylists: 'rapcaviar',
      });
    });

    rerender({ artist: artistB });

    await act(async () => {
      result.current.flushSave();
      await Promise.resolve();
    });

    expect(mockSaveProfile).not.toHaveBeenCalled();
    expect(mockOnRefresh).not.toHaveBeenCalled();
  });

  it('does not apply an older profile A acknowledgment over newer local input', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    const firstPromise = new Promise(resolve => {
      resolveFirst = resolve;
    });
    mockSaveProfile.mockImplementationOnce(() => firstPromise);

    const artistA = makeArtist();
    const { result } = renderHook(() =>
      useSettingsProfile({
        artist: artistA,
        onArtistUpdate: mockOnArtistUpdate,
        onRefresh: mockOnRefresh,
      })
    );

    act(() => {
      result.current.saveProfile({
        displayName: 'Older',
        username: 'alice',
        location: 'NYC',
        hometown: 'Boston',
        careerHighlights: 'sold out',
        targetPlaylists: 'rapcaviar',
      });
      result.current.flushSave();
    });

    act(() => {
      result.current.saveProfile({
        displayName: 'Newer',
        username: 'alice',
        location: 'NYC',
        hometown: 'Boston',
        careerHighlights: 'sold out',
        targetPlaylists: 'rapcaviar',
      });
    });

    await act(async () => {
      resolveFirst?.({
        profile: {
          username: 'alice',
          displayName: 'Older',
          location: 'NYC',
          settings: { hometown: 'Boston' },
        },
      });
      await firstPromise;
      result.current.flushSave();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.formData.displayName).not.toBe('Older');
  });

  it('clears the saving indicator when a stale acknowledgment is skipped', async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    const firstPromise = new Promise(resolve => {
      resolveFirst = resolve;
    });
    mockSaveProfile.mockImplementationOnce(() => firstPromise);

    const artistA = makeArtist();
    const { result } = renderHook(() =>
      useSettingsProfile({
        artist: artistA,
        onArtistUpdate: mockOnArtistUpdate,
        onRefresh: mockOnRefresh,
      })
    );

    act(() => {
      result.current.saveProfile({
        displayName: 'Older',
        username: 'alice',
        location: 'NYC',
        hometown: 'Boston',
        careerHighlights: 'sold out',
        targetPlaylists: 'rapcaviar',
      });
      result.current.flushSave();
    });

    act(() => {
      result.current.saveProfile({
        displayName: 'Alice',
        username: 'alice',
        location: 'NYC',
        hometown: 'Boston',
        careerHighlights: 'sold out',
        targetPlaylists: 'rapcaviar',
      });
    });

    await act(async () => {
      resolveFirst?.({
        profile: {
          username: 'alice',
          displayName: 'Older',
          location: 'NYC',
          settings: { hometown: 'Boston' },
        },
      });
      await firstPromise;
      result.current.flushSave();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.formData.displayName).not.toBe('Older');
    expect(result.current.profileSaveStatus.saving).toBe(false);
    expect(result.current.profileSaveStatus.success).not.toBe(true);
  });

  it('keeps saving active through an automatic retry until the write settles', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    const randomValues = vi
      .spyOn(globalThis.crypto, 'getRandomValues')
      .mockImplementation(array => {
        if (array instanceof Uint32Array) array.fill(0x80000000);
        return array;
      });
    let rejectFirst: ((error: Error) => void) | undefined;
    const firstRequest = new Promise((_resolve, reject) => {
      rejectFirst = reject;
    });
    let resolveRetry: ((value: unknown) => void) | undefined;
    const retryRequest = new Promise(resolve => {
      resolveRetry = resolve;
    });
    mockSaveProfile
      .mockImplementationOnce(() => firstRequest)
      .mockImplementationOnce(() => retryRequest);
    const artist = makeArtist();
    const { result, unmount } = renderHook(() =>
      useSettingsProfile({ artist, onRefresh: mockOnRefresh })
    );

    try {
      await act(async () => {
        result.current.saveProfile({
          ...result.current.formData,
          displayName: 'Alice Updated',
        });
        result.current.flushSave();
      });
      expect(mockSaveProfile).toHaveBeenCalledOnce();
      expect(result.current.profileSaveStatus.saving).toBe(true);

      await act(async () => {
        rejectFirst?.(new TypeError('Network request failed'));
        await Promise.resolve();
      });
      expect(mockSaveProfile).toHaveBeenCalledOnce();
      // Per-attempt failure must not enable a parallel manual retry.
      expect(result.current.profileSaveStatus.saving).toBe(true);
      expect(result.current.profileSaveStatus.success).not.toBe(true);
      expect(mockOnRefresh).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersToNextTimerAsync();
      });
      expect(mockSaveProfile).toHaveBeenCalledTimes(2);
      expect(result.current.profileSaveStatus.saving).toBe(true);

      await act(async () => {
        resolveRetry?.({
          profile: {
            username: 'alice',
            displayName: 'Alice Updated',
            location: 'NYC',
            settings: { hometown: 'Boston' },
          },
        });
        await retryRequest;
      });
      expect(result.current.profileSaveStatus).toMatchObject({
        saving: false,
        success: true,
        error: null,
      });
      expect(mockOnRefresh).toHaveBeenCalledOnce();
      expect(mockSaveProfile).toHaveBeenCalledTimes(2);
    } finally {
      unmount();
      randomValues.mockRestore();
      vi.useRealTimers();
    }
  });

  it('keeps the avatar pending until the profile acknowledges the new photo', async () => {
    let resolveUpdate: ((value: unknown) => void) | undefined;
    mockUpdateProfile.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveUpdate = resolve;
        })
    );
    const artist = makeArtist({
      image_url: 'https://example.com/original.jpg',
    });
    const { result } = renderHook(() => {
      const profile = useSettingsProfile({
        artist,
        onArtistUpdate: mockOnArtistUpdate,
        onRefresh: mockOnRefresh,
      });
      return useAvatarUpload({
        src: artist.image_url,
        onUpload: profile.handleAvatarUpload,
      });
    });
    let upload: Promise<void> | undefined;

    await act(async () => {
      upload = result.current.handleFileUpload(
        new File(['photo'], 'portrait.jpg', { type: 'image/jpeg' })
      );
      await Promise.resolve();
    });

    expect(mockUpdateProfile).toHaveBeenCalledWith({
      profileId: artist.id,
      updates: { avatarUrl: 'https://example.com/new-avatar.jpg' },
    });
    expect(result.current.uploadStatus).toBe('uploading');
    expect(mockOnArtistUpdate).not.toHaveBeenCalled();
    expect(mockOnRefresh).not.toHaveBeenCalled();

    await act(async () => {
      resolveUpdate?.({
        profile: { avatarUrl: 'https://example.com/saved-avatar.jpg' },
      });
      await upload;
    });

    expect(result.current.uploadStatus).toBe('success');
    expect(result.current.previewUrl).toBe(
      'https://example.com/saved-avatar.jpg'
    );
    expect(mockOnArtistUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: artist.id,
        image_url: 'https://example.com/saved-avatar.jpg',
      })
    );
    expect(mockOnRefresh).toHaveBeenCalledOnce();
  });

  it('restores the original avatar and allows retry when profile persistence fails', async () => {
    const failure = new Error('Could not save profile photo');
    mockUpdateProfile.mockRejectedValueOnce(failure);
    const onError = vi.fn();
    const artist = makeArtist({
      image_url: 'https://example.com/original.jpg',
    });
    const { result } = renderHook(() => {
      const profile = useSettingsProfile({
        artist,
        onArtistUpdate: mockOnArtistUpdate,
        onRefresh: mockOnRefresh,
      });
      return useAvatarUpload({
        src: artist.image_url,
        onUpload: profile.handleAvatarUpload,
        onError,
      });
    });
    const file = new File(['photo'], 'portrait.jpg', { type: 'image/jpeg' });

    await act(async () => {
      await result.current.handleFileUpload(file);
    });

    expect(result.current.uploadStatus).toBe('error');
    expect(result.current.isUploading).toBe(false);
    expect(result.current.previewUrl ?? artist.image_url).toBe(
      artist.image_url
    );
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure.message);
    expect(mockOnArtistUpdate).not.toHaveBeenCalled();
    expect(mockOnRefresh).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleFileUpload(file);
    });

    expect(result.current.uploadStatus).toBe('success');
    expect(result.current.previewUrl).toBe(
      'https://example.com/new-avatar.jpg'
    );
    expect(mockOnRefresh).toHaveBeenCalledOnce();
  });
});
