import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TeleprompterRecordingContext } from '@/lib/teleprompter/types';

const mocks = vi.hoisted(() => ({
  openStudioCamera: vi.fn(),
  startTakeRecording: vi.fn(),
  track: vi.fn(),
  upload: vi.fn(),
}));

vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => ({ userId: 'user_1' }),
}));

vi.mock('@/lib/teleprompter/analytics', () => ({
  trackTeleprompterFunnel: mocks.track,
}));

vi.mock('@/lib/teleprompter/takes/client', () => ({
  uploadTeleprompterTake: mocks.upload,
  setTeleprompterTakeKeptClient: vi.fn(),
}));

vi.mock('@/lib/chat/transcriber', () => ({
  isWebSpeechTranscriptionSupported: () => false,
  createWebSpeechTranscriber: vi.fn(),
}));

vi.mock('@/lib/teleprompter/studio-recorder', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/teleprompter/studio-recorder')
  >()),
  canUseStudioCamera: () => true,
  openStudioCamera: mocks.openStudioCamera,
  startTakeRecording: mocks.startTakeRecording,
}));

import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TeleprompterStudio } from './TeleprompterStudio';

const context: TeleprompterRecordingContext = {
  profileId: 'profile_1',
  kind: 'promo',
  title: 'Release day shout-out',
  script: 'Tonight I play it live.',
  showcaseVariant: 'direct',
  source: 'chat_proposal',
};

beforeAll(() => {
  Element.prototype.scrollTo = vi.fn();
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
});

beforeEach(() => {
  mocks.openStudioCamera.mockReset();
  mocks.track.mockReset();
  mocks.upload.mockReset();
});

describe('TeleprompterStudio', () => {
  it('opens on the script once the camera is live', async () => {
    mocks.openStudioCamera.mockResolvedValue({ getTracks: () => [] });
    const onClose = vi.fn();
    render(<TeleprompterStudio context={context} onClose={onClose} />);

    await waitFor(() =>
      expect(screen.getByLabelText('Start recording')).not.toBeDisabled()
    );
    expect(screen.getByTestId('teleprompter-studio-script')).toHaveTextContent(
      'Tonight'
    );
    expect(mocks.track).toHaveBeenCalledWith(
      'teleprompter_studio_opened',
      expect.objectContaining({ followMode: 'speed' })
    );

    fireEvent.click(screen.getByTestId('teleprompter-studio-close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps the take clock running when the speed changes mid-take', async () => {
    mocks.openStudioCamera.mockResolvedValue({ getTracks: () => [] });
    mocks.startTakeRecording.mockReturnValue({
      stop: vi.fn(),
      cancel: vi.fn(),
    });
    render(<TeleprompterStudio context={context} onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByLabelText('Start recording')).not.toBeDisabled()
    );

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      fireEvent.click(screen.getByLabelText('Start recording'));
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.getByText(/Take 1 · 0:03/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Speed/ }));
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByText(/Take 1 · 0:04/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the light panel above the dock, never inside it', async () => {
    mocks.openStudioCamera.mockResolvedValue({ getTracks: () => [] });
    render(<TeleprompterStudio context={context} onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByLabelText('Start recording')).not.toBeDisabled()
    );
    const light = screen.getByRole('button', { name: 'Light' });

    fireEvent.click(light);
    const panel = screen.getByTestId('teleprompter-studio-light');
    const dock = screen.getByRole('region', { name: 'Studio Controls' });
    expect(light).toHaveAttribute('aria-expanded', 'true');
    expect(panel.compareDocumentPosition(dock)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    fireEvent.click(light);
    expect(screen.queryByTestId('teleprompter-studio-light')).toBeNull();
  });

  it('retries a failed take, then closes the takes sheet back to the studio', async () => {
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:take-1');
    const recording = new Blob(['take'], { type: 'video/webm' });
    mocks.openStudioCamera.mockResolvedValue({ getTracks: () => [] });
    mocks.startTakeRecording.mockReturnValue({
      stop: vi.fn(() => Promise.resolve({ blob: recording, durationMs: 1000 })),
      cancel: vi.fn(),
    });
    mocks.upload
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ takeId: 'take_1' });
    const onClose = vi.fn();
    render(<TeleprompterStudio context={context} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByLabelText('Start recording')).not.toBeDisabled()
    );

    fireEvent.click(screen.getByLabelText('Start recording'));
    fireEvent.click(screen.getByLabelText('Stop recording'));
    fireEvent.click(await screen.findByRole('button', { name: 'Takes 1' }));
    fireEvent.click(await screen.findByRole('button', { name: /Retry/ }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull()
    );
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.upload.mock.calls[1]?.[0].blob).toBe(recording);

    fireEvent.click(screen.getByRole('button', { name: 'Close takes' }));
    expect(screen.queryByRole('button', { name: 'Close takes' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    createObjectURL.mockRestore();
  });

  it('releases a camera that opens after the studio closed', async () => {
    let resolveCamera: (stream: unknown) => void = () => undefined;
    mocks.openStudioCamera.mockReturnValue(
      new Promise(resolve => {
        resolveCamera = resolve;
      })
    );
    const stop = vi.fn();
    const { unmount } = render(
      <TeleprompterStudio context={context} onClose={vi.fn()} />
    );

    unmount();
    resolveCamera({ getTracks: () => [{ stop }, { stop }] });

    await waitFor(() => expect(stop).toHaveBeenCalledTimes(2));
  });

  it('explains a blocked camera', async () => {
    mocks.openStudioCamera.mockRejectedValue(
      new DOMException('denied', 'NotAllowedError')
    );
    render(<TeleprompterStudio context={context} onClose={vi.fn()} />);

    expect(
      await screen.findByText('Jovie needs your camera and mic')
    ).toBeInTheDocument();
    expect(mocks.track).toHaveBeenCalledWith(
      'teleprompter_studio_camera_blocked',
      expect.objectContaining({ reason: 'denied' })
    );
  });

  it('passes axe with the camera live and with the camera blocked', async () => {
    mocks.openStudioCamera.mockResolvedValue({ getTracks: () => [] });
    const live = render(
      <TeleprompterStudio context={context} onClose={vi.fn()} />
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Start recording')).not.toBeDisabled()
    );
    await expectNoA11yViolations(document.body);
    live.unmount();

    mocks.openStudioCamera.mockRejectedValue(
      new DOMException('denied', 'NotAllowedError')
    );
    render(<TeleprompterStudio context={context} onClose={vi.fn()} />);
    await screen.findByText('Jovie needs your camera and mic');
    await expectNoA11yViolations(document.body);
  });
});
