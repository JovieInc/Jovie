import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let listeners: Record<string, Array<() => void>>;

function MockAudioConstructor() {
  listeners = {};
  return {
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    addEventListener: (event: string, handler: () => void) => {
      (listeners[event] ??= []).push(handler);
    },
    paused: true,
    src: '',
    preload: '',
    currentTime: 0,
    duration: 0,
  };
}
vi.stubGlobal('Audio', MockAudioConstructor);

const queue = ['a', 'b', 'c'].map(id => ({
  id,
  title: `Track ${id}`,
  audioUrl: `https://cdn.example.com/${id}.mp3`,
  artworkUrl: `https://cdn.example.com/${id}.jpg`,
}));

async function setup() {
  const mod = await import(
    '@/components/organisms/release-sidebar/useTrackAudioPlayer'
  );
  return renderHook(() => mod.useTrackAudioPlayer());
}

describe('userStartSeq (the now-playing flip gate)', () => {
  beforeEach(() => vi.resetModules());

  it('bumps once per user-started track', async () => {
    const { result } = await setup();
    expect(result.current.playbackState.userStartSeq).toBe(0);
    await act(async () => {
      await result.current.toggleTrack(queue[0], { queue });
    });
    expect(result.current.playbackState.userStartSeq).toBe(1);
    await act(async () => {
      await result.current.toggleTrack(queue[2], { queue });
    });
    expect(result.current.playbackState.userStartSeq).toBe(2);
  });

  it('does not bump on pause or resume of the same track', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.toggleTrack(queue[0], { queue });
    });
    await act(async () => {
      await result.current.toggleTrack(queue[0], { queue });
    });
    expect(result.current.playbackState.userStartSeq).toBe(1);
  });

  it('does not bump on auto-advance or next/previous', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.toggleTrack(queue[0], { queue });
    });
    await act(async () => {
      for (const handler of listeners.ended ?? []) handler();
    });
    expect(result.current.playbackState.activeTrackId).toBe('b');
    await act(async () => {
      await result.current.playNext();
    });
    expect(result.current.playbackState.activeTrackId).toBe('c');
    await act(async () => {
      await result.current.playPrevious();
    });
    expect(result.current.playbackState.userStartSeq).toBe(1);
  });
});
