import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioWaveformEditor } from '@/components/features/release/AudioWaveformEditor';
import { ReleaseAudioAssetPanel } from '@/components/features/release/ReleaseAudioAssetPanel';
import { AudioPreviewError } from '@/lib/audio/decode-waveform-peaks';
import { expectSharedButtonSides } from '@/tests/fixtures/shared-button-sides';

afterEach(() => expectSharedButtonSides());

const blobUploadMock = vi.fn();
const decodeWaveformPeaksMock = vi.fn();

vi.mock('@vercel/blob/client', () => ({
  uploadPresigned: (...args: unknown[]) => blobUploadMock(...args),
}));

vi.mock('@/lib/audio/decode-waveform-peaks', async importOriginal => {
  const mod =
    await importOriginal<typeof import('@/lib/audio/decode-waveform-peaks')>();
  return {
    ...mod,
    decodeWaveformPeaks: (...args: unknown[]) =>
      decodeWaveformPeaksMock(...args),
  };
});

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('ReleaseAudioAssetPanel', () => {
  const renderAttachedPreview = () =>
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
        previewUrl='https://cdn.example.com/preview.mp3'
        durationMs={120_000}
      />
    );
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    decodeWaveformPeaksMock.mockResolvedValue({
      peaks: [0.2, 0.8, 0.5],
      durationMs: 120_000,
    });
  });

  it('retries a failed waveform directly without replacing its attachment', async () => {
    const { decodeWaveformPeaks } = await vi.importActual<
      typeof import('@/lib/audio/decode-waveform-peaks')
    >('@/lib/audio/decode-waveform-peaks');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: vi.fn().mockRejectedValue(new TypeError('stream dropped')),
      })
    );
    decodeWaveformPeaksMock.mockImplementationOnce(decodeWaveformPeaks);
    const audioUrl = 'https://cdn.example.com/preview.mp3';
    render(<AudioWaveformEditor audioUrl={audioUrl} />);

    expect(
      await screen.findByTestId('audio-preview-unavailable')
    ).toHaveTextContent('Check your connection');
    fireEvent.click(await screen.findByTestId('audio-preview-retry'));
    await screen.findByTestId('audio-waveform-editor');

    expect(decodeWaveformPeaksMock).toHaveBeenCalledTimes(2);
    expect(decodeWaveformPeaksMock).toHaveBeenNthCalledWith(1, audioUrl);
    expect(decodeWaveformPeaksMock).toHaveBeenNthCalledWith(2, audioUrl);
    expect(screen.queryByTestId('audio-preview-unavailable')).toBeNull();
  });

  it('renders an upload dropzone when audio is missing', () => {
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
      />
    );

    expect(screen.getByTestId('release-audio-dropzone')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Upload audio for Take Me Over')
    ).toBeInTheDocument();
    // Idle feedback reserves no space, so no gap opens under the dropzone.
    const feedback = screen.getByTestId('release-audio-upload-feedback');
    expect(feedback).not.toHaveClass('pt-1.5');
    expect(feedback).not.toHaveClass('min-h-12');
  });

  it('renders waveform editor when preview audio exists', async () => {
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
        previewUrl='https://cdn.example.com/preview.mp3'
        durationMs={120_000}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('release-audio-ready')).toBeInTheDocument();
    });
    expect(screen.getByTestId('audio-waveform-editor')).toBeInTheDocument();
    expect(
      screen.queryByTestId('release-audio-dropzone')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Play waveform preview' })
    ).toBeInTheDocument();
  });

  it('shows a named-rule message and CTA for unsupported types', async () => {
    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
      />
    );

    fireEvent.change(screen.getByLabelText('Upload audio for Take Me Over'), {
      target: {
        files: [new File(['not-audio'], 'notes.txt', { type: 'text/plain' })],
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId('upload-rule')).toBeInTheDocument();
    });
    expect(screen.getByTestId('upload-rule').textContent).toMatch(
      /Supported types/i
    );
    expect(screen.getByTestId('upload-rejection-cta')).toHaveTextContent(
      /Choose another file/i
    );
    expect(screen.getByTestId('upload-request-type-cta')).toBeInTheDocument();
    expect(blobUploadMock).not.toHaveBeenCalled();
  });

  it('reports Blob progress while uploading a replacement and surfaces a failed confirmation', async () => {
    let reportProgress: (event: { percentage: number }) => void = () => {};
    let finishUpload: (blob: { url: string; pathname: string }) => void =
      () => {};
    blobUploadMock.mockImplementationOnce((_path, _file, options) => {
      reportProgress = options.onUploadProgress;
      return new Promise(resolve => {
        finishUpload = resolve;
      });
    });
    let finishConfirmation: (response: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url === '/api/library/audio/confirm'
          ? new Promise<Response>(resolve => {
              finishConfirmation = resolve;
            })
          : Promise.resolve(new Response('{}'))
      )
    );

    renderAttachedPreview();
    fireEvent.change(screen.getByLabelText('Replace audio for Take Me Over'), {
      target: {
        files: [new File(['audio'], 'replacement.mp3', { type: 'audio/mpeg' })],
      },
    });

    const bar = screen.getByRole('progressbar', { name: 'Uploading Audio' });
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    act(() => reportProgress({ percentage: 43 }));
    expect(bar).toHaveAttribute('aria-valuenow', '43');
    expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled();

    await act(async () => {
      finishUpload({
        url: 'https://cdn.example.com/replacement.mp3',
        pathname: 'library/audio/replacement.mp3',
      });
    });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Attaching audio…')).toBeInTheDocument();

    await act(async () => {
      finishConfirmation(
        new Response(JSON.stringify({ error: 'Release already has audio' }), {
          status: 409,
        })
      );
    });
    expect(screen.getByTestId('upload-generic-error')).toHaveTextContent(
      'Release already has audio'
    );
    expect(screen.getByRole('button', { name: 'Replace' })).toBeEnabled();
  });

  it('uploads audio and reveals the waveform editor', async () => {
    blobUploadMock.mockResolvedValue({
      url: 'https://cdn.example.com/uploaded.mp3',
      pathname: 'library/audio/uploaded.mp3',
    });
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          previewUrl: 'https://cdn.example.com/uploaded.mp3',
        }),
        { status: 200 }
      )
    );
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ snippet: null }))
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
      />
    );

    fireEvent.change(screen.getByLabelText('Upload audio for Take Me Over'), {
      target: {
        files: [
          new File(['audio'], 'take-me-over.mp3', { type: 'audio/mpeg' }),
        ],
      },
    });

    expect(
      await screen.findByTestId('audio-waveform-editor')
    ).toBeInTheDocument();
    expect(blobUploadMock).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/audio/confirm',
      expect.objectContaining({ method: 'POST' })
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/library/audio/snippet?releaseId=release-1&previewUrl=https%3A%2F%2Fcdn.example.com%2Fuploaded.mp3'
      )
    );
  });

  it('confirms a saved snippet is ready for promos', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve(
          Response.json({
            snippet:
              init?.method === 'POST' ? { startMs: 0, endMs: 15_000 } : null,
          })
        )
      )
    );
    renderAttachedPreview();

    fireEvent.click(await screen.findByTestId('audio-snippet-save'));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Snippet saved for promos')
    );
  });

  it('uploads a file handed over by a parent attach control exactly once', async () => {
    blobUploadMock.mockResolvedValue({
      url: 'https://cdn.example.com/attached.mp3',
      pathname: 'library/audio/attached.mp3',
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          previewUrl: 'https://cdn.example.com/attached.mp3',
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['audio'], 'attached.mp3', { type: 'audio/mpeg' });
    const onUploaded = vi.fn();

    const { rerender } = render(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
        pendingFile={file}
        onUploaded={onUploaded}
      />
    );
    rerender(
      <ReleaseAudioAssetPanel
        releaseId='release-1'
        releaseTitle='Take Me Over'
        pendingFile={file}
        onUploaded={onUploaded}
      />
    );

    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(
        'https://cdn.example.com/attached.mp3'
      )
    );
    expect(blobUploadMock).toHaveBeenCalledTimes(1);
  });

  it('shows "Audio preview unavailable" with retry when preview fetch fails', async () => {
    decodeWaveformPeaksMock.mockRejectedValueOnce(
      new AudioPreviewError('network')
    );

    renderAttachedPreview();
    await screen.findByTestId('audio-preview-unavailable');

    expect(screen.getByTestId('release-audio-ready')).toBeInTheDocument();
    expect(screen.queryByTestId('release-audio-dropzone')).toBeNull();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(screen.getByText('Audio preview unavailable')).toBeInTheDocument();

    decodeWaveformPeaksMock.mockResolvedValueOnce({
      peaks: [0.2, 0.8],
      durationMs: 120_000,
    });
    fireEvent.click(screen.getByTestId('audio-preview-retry'));

    await screen.findByTestId('audio-waveform-editor');
    expect(decodeWaveformPeaksMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['removed', 404, 'File no longer available'],
    ['permission', 403, 'Preview not permitted'],
  ] as const)(
    'does not offer retry for %s sources',
    async (reason, status, title) => {
      decodeWaveformPeaksMock.mockRejectedValueOnce(
        new AudioPreviewError(reason, status)
      );

      renderAttachedPreview();
      await screen.findByTestId('audio-preview-unavailable');
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.queryByTestId('audio-preview-retry')).toBeNull();
    }
  );
});

describe('AudioWaveformEditor play glyph', () => {
  it('draws the play triangle through PlayIcon (JOV-12568)', () => {
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../../components/features/release/AudioWaveformEditor.tsx'
      ),
      'utf8'
    );

    expect(source).toContain('<PlayIcon');
    expect(source).toContain("from '@/components/atoms/PlayIcon'");
    expect(source).not.toContain('translate-x-px');
  });
});
