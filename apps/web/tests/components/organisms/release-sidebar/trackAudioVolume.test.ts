import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useTrackAudioPlayer } from '@/components/organisms/release-sidebar/useTrackAudioPlayer';

it('retains the playback level through mute and unmutes when adjusting it', () => {
  const { result } = renderHook(() => useTrackAudioPlayer());

  act(() => result.current.setVolume(0.4));
  act(() => result.current.toggleMute());
  expect(result.current.playbackState).toMatchObject({
    volume: 0.4,
    muted: true,
  });

  act(() => result.current.toggleMute());
  expect(result.current.playbackState).toMatchObject({
    volume: 0.4,
    muted: false,
  });

  act(() => result.current.toggleMute());
  act(() => result.current.setVolume(0.7));
  expect(result.current.playbackState).toMatchObject({
    volume: 0.7,
    muted: false,
  });
});
