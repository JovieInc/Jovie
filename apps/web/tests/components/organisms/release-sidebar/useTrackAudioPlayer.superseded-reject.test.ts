import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let audioEventListeners: Record<string, Array<() => void>>;
let nextPlayMock: ReturnType<typeof vi.fn> | null = null;
let mockAudio: {
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  paused: boolean;
  src: string;
  preload: string;
  currentTime: number;
  duration: number;
};

function createMockAudio() {
  audioEventListeners = {};
  mockAudio = {
    play: nextPlayMock ?? vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    addEventListener: vi.fn((event: string, handler: () => void) => {
      (audioEventListeners[event] ??= []).push(handler);
    }),
    paused: true,
    src: '',
    preload: '',
    currentTime: 0,
    duration: 0,
  };
  nextPlayMock = null;
  return mockAudio;
}

function MockAudioConstructor() {
  return createMockAudio();
}
vi.stubGlobal('Audio', MockAudioConstructor);

async function importFresh() {
  const mod = await import(
    '@/components/organisms/release-sidebar/useTrackAudioPlayer'
  );
  return mod.useTrackAudioPlayer;
}

describe('useTrackAudioPlayer superseded rejection', () => {
  beforeEach(() => {
    vi.resetModules();
    nextPlayMock = null;
  });

  it('keeps the latest track playing when an earlier play() rejects', async () => {
    let rejectFirstPlay: ((error: Error) => void) | undefined;
    nextPlayMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirstPlay = reject;
          })
      )
      .mockResolvedValueOnce(undefined);

    const useTrackAudioPlayer = await importFresh();
    const { result } = renderHook(() => useTrackAudioPlayer());
    const errorCb = vi.fn();
    act(() => result.current.onError(errorCb));
    let firstToggle: Promise<void> | undefined;

    await act(async () => {
      firstToggle = result.current.toggleTrack({
        id: 'track-1',
        title: 'First Song',
        audioUrl: 'https://cdn.example.com/first.mp3',
      });
      await result.current.toggleTrack({
        id: 'track-2',
        title: 'Second Song',
        audioUrl: 'https://cdn.example.com/second.mp3',
      });
      for (const listener of audioEventListeners.play ?? []) listener();
      rejectFirstPlay?.(new Error('Playback blocked'));
      await expect(firstToggle).rejects.toThrow('Playback blocked');
    });

    expect(mockAudio.src).toBe('https://cdn.example.com/second.mp3');
    expect(result.current.playbackState.activeTrackId).toBe('track-2');
    expect(result.current.playbackState.isPlaying).toBe(true);
    expect(errorCb).not.toHaveBeenCalled();
  });
});
