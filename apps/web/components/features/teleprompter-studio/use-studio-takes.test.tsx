import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeleprompterRecordingContext } from '@/lib/teleprompter/types';
import type { StudioTake } from './StudioTakesSheet';

const mocks = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock('@/lib/teleprompter/analytics', () => ({
  trackTeleprompterFunnel: vi.fn(),
}));

vi.mock('@/lib/teleprompter/takes/client', () => ({
  uploadTeleprompterTake: mocks.upload,
  setTeleprompterTakeKeptClient: vi.fn(),
}));

import { studioFunnel, useStudioTakes } from './use-studio-takes';

const context: TeleprompterRecordingContext = {
  profileId: 'profile_1',
  kind: 'promo',
  title: 'Release day shout-out',
  script: 'Tonight I play it live.',
  showcaseVariant: 'direct',
  source: 'chat_proposal',
};

const take: StudioTake = {
  id: 'take_1',
  number: 2,
  source: 'script',
  durationMs: 1000,
  localUrl: 'blob:take-1',
  status: 'uploading',
  kept: false,
};

afterEach(() => vi.unstubAllGlobals());

describe('useStudioTakes', () => {
  it('retries a failed take with the recording the page may not fetch', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Refused by CSP')))
    );
    const recording = new Blob(['take'], { type: 'video/webm' });
    const onNotice = vi.fn();
    mocks.upload
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ takeId: 'take_1' });
    const { result } = renderHook(() =>
      useStudioTakes({
        context,
        funnel: studioFunnel(context),
        userId: 'user_1',
        onNotice,
      })
    );

    act(() => result.current.addTake(take, recording));
    await waitFor(() => expect(result.current.takes[0]?.status).toBe('failed'));

    act(() => result.current.retrySave('take_1'));
    await waitFor(() => expect(result.current.takes[0]?.status).toBe('saved'));
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.upload.mock.calls[1]?.[0].blob).toBe(recording);
    expect(onNotice).not.toHaveBeenCalled();
  });
});
