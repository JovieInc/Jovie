import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudioWaveformEditor } from './AudioWaveformEditor';

const decodeWaveformPeaks = vi.hoisted(() =>
  vi.fn(async () => {
    throw Object.assign(new Error('offline'), { name: 'AudioPreviewError' });
  })
);

vi.mock('@/lib/audio/decode-waveform-peaks', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/audio/decode-waveform-peaks')>();
  return { ...actual, decodeWaveformPeaks };
});

vi.mock(
  '@/components/organisms/release-sidebar/useTrackAudioPlayer',
  async importOriginal => {
    const actual =
      await importOriginal<
        typeof import('@/components/organisms/release-sidebar/useTrackAudioPlayer')
      >();
    return {
      ...actual,
      useTrackAudioPlayer: () => ({
        playbackState: { trackId: null, isPlaying: false },
        playTrack: vi.fn(),
        toggleTrack: vi.fn(),
      }),
    };
  }
);

describe('AudioWaveformEditor', () => {
  it('shows the retry control when the preview cannot load', async () => {
    const { container } = render(
      <AudioWaveformEditor audioUrl='https://cdn.example.com/preview.mp3' />
    );

    await waitFor(() =>
      expect(
        screen.getByTestId('audio-preview-unavailable')
      ).toBeInTheDocument()
    );
    expect(screen.getByTestId('audio-preview-retry')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('retries the preview from the failure copy', async () => {
    const user = userEvent.setup();
    render(
      <AudioWaveformEditor audioUrl='https://cdn.example.com/preview.mp3' />
    );

    const retry = await screen.findByTestId('audio-preview-retry');
    decodeWaveformPeaks.mockClear();
    await user.click(retry);

    await waitFor(() => expect(decodeWaveformPeaks).toHaveBeenCalled());
  });
});
