import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { useYouTubeImport } from './useYouTubeImport';

const { refresh, push, success, error } = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push }) }));
vi.mock('@/components/feedback', () => ({ toast: { success, error } }));

describe('YouTube importer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('resumes a partial import for the same identity and refreshes once', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ state: 'partial', resumable: true })
      )
      .mockResolvedValueOnce(
        Response.json({ counts: { imported: 2, discovered: 3 } })
      );
    vi.stubGlobal('fetch', post);
    const { result } = renderHook(() =>
      useYouTubeImport({
        creatorProfileId: 'artist',
        youtubeConnected: true,
        returnTo: APP_ROUTES.SETTINGS_CONNECTORS,
      })
    );
    await act(async () => result.current.handleYouTubeImport());
    expect(post).toHaveBeenCalledTimes(2);
    for (const request of post.mock.calls) {
      expect(request).toEqual([
        '/api/youtube-library/sync',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ creatorProfileId: 'artist', mode: 'page' }),
        }),
      ]);
    }
    expect(success).toHaveBeenCalledWith('Imported 2 of 3 YouTube videos');
    expect(error).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });
});
