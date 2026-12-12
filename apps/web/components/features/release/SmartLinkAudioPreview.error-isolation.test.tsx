import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackState } from '@/components/organisms/release-sidebar/track-audio-state';
import { SmartLinkAudioPreview } from './SmartLinkAudioPreview';

type ErrorListener = (reason: PlaybackState['lastErrorReason']) => void;

const mocks = vi.hoisted(() => ({
  player: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: mocks.player,
}));
vi.mock('@/components/feedback', () => ({
  toast: { error: mocks.toastError },
}));

const previewProps = {
  title: 'Signal Fire',
  artistName: 'The Artist',
  artworkUrl: null,
  previewUrl: 'https://media.example.com/preview.mp3',
};

function mockPlayer(playbackStatus: PlaybackState['playbackStatus'] = 'idle') {
  const listeners = new Set<ErrorListener>();
  mocks.player.mockReturnValue({
    playbackState: {
      activeTrackId: 'active-track',
      playbackStatus,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    },
    toggleTrack: vi.fn(),
    seek: vi.fn(),
    onError: (listener: ErrorListener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
  return (reason: PlaybackState['lastErrorReason']) => {
    for (const listener of listeners) listener(reason);
  };
}

function renderTwoPreviews() {
  render(
    <>
      <section aria-label='Active track'>
        <SmartLinkAudioPreview {...previewProps} contentId='active-track' />
      </section>
      <section aria-label='Other track'>
        <SmartLinkAudioPreview {...previewProps} contentId='other-track' />
      </section>
    </>
  );
  return {
    active: within(screen.getByRole('region', { name: 'Active track' })),
    other: within(screen.getByRole('region', { name: 'Other track' })),
  };
}

describe('SmartLinkAudioPreview shared-player errors', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows Unavailable only on the card for the failed track', () => {
    mockPlayer('error');
    const { active, other } = renderTwoPreviews();

    expect(active.getByText('Unavailable')).toBeInTheDocument();
    expect(other.queryByText('Unavailable')).not.toBeInTheDocument();
    expect(other.getByRole('button', { name: 'Play preview' })).toBeEnabled();
  });

  it('disables only the card for the loading track', () => {
    mockPlayer('loading');
    const { active, other } = renderTwoPreviews();

    expect(
      active.getByRole('button', { name: 'Loading preview' })
    ).toBeDisabled();
    expect(other.getByRole('button', { name: 'Play preview' })).toBeEnabled();
  });

  it('shows a toast when playback fails', () => {
    const emitError = mockPlayer();
    render(
      <SmartLinkAudioPreview {...previewProps} contentId='active-track' />
    );

    emitError('media_error');

    expect(mocks.toastError).toHaveBeenCalledExactlyOnceWith(
      'Preview unavailable'
    );
  });

  it('does not toast for a missing preview source', () => {
    const emitError = mockPlayer();
    render(
      <SmartLinkAudioPreview {...previewProps} contentId='active-track' />
    );

    emitError('missing_source');

    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('stops listening for playback errors after unmount', () => {
    const emitError = mockPlayer();
    const { unmount } = render(
      <SmartLinkAudioPreview {...previewProps} contentId='active-track' />
    );
    emitError('media_error');
    expect(mocks.toastError).toHaveBeenCalledTimes(1);

    unmount();
    emitError('media_error');

    expect(mocks.toastError).toHaveBeenCalledTimes(1);
  });
});
