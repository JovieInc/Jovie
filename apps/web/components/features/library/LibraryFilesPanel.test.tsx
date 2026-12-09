import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryFilesPanel } from './LibraryFilesPanel';

vi.mock('@/lib/audio/decode-waveform-peaks', () => ({
  decodeWaveformPeaks: vi
    .fn()
    .mockResolvedValue({ peaks: [0.4, 0.8], durationMs: 120_000 }),
  isAudioPreviewError: () => false,
}));

const asset = (overrides: Partial<LibraryReleaseAsset> = {}) =>
  ({
    id: 'release-1',
    title: 'Take Me Over',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    hasArtwork: true,
    ...overrides,
  }) as LibraryReleaseAsset;

describe('LibraryFilesPanel certificate', () => {
  it('renders the populated file list axe-clean', async () => {
    const { container } = render(
      <LibraryFilesPanel
        asset={asset({ previewUrl: 'https://cdn.example.com/master.mp3' })}
        downloads={[
          {
            id: 'download-1',
            releaseId: 'release-1',
            title: 'Stem pack',
            fileName: 'stems.zip',
          },
        ]}
      />
    );

    expect(screen.getByTestId('library-files-list')).toHaveTextContent(
      'master.mp3'
    );
    await expectNoA11yViolations(container);
  });

  it('opens the file detail from the row and returns with Back', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <LibraryFilesPanel
        asset={asset({ previewUrl: 'https://cdn.example.com/master.mp3' })}
        downloads={[]}
      />
    );

    await user.click(screen.getByRole('button', { name: /master\.mp3/ }));
    expect(screen.getByTestId('library-file-detail')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to files' }));
    expect(screen.getByTestId('library-files-list')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the disabled read-only panel axe-clean', async () => {
    const { container } = render(
      <LibraryFilesPanel asset={asset()} downloads={[]} disabled />
    );

    expect(screen.getByTestId('library-attach-file')).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it('keeps a long file name readable in the list', async () => {
    const { container } = render(
      <LibraryFilesPanel
        asset={asset()}
        downloads={[
          {
            id: 'download-long',
            releaseId: 'release-1',
            title: 'Stem pack',
            fileName:
              'take-me-over-final-mastered-mix-3-2026-remaster-from-the-original-session-tapes.zip',
          },
        ]}
      />
    );

    expect(screen.getByTestId('library-files-list')).toHaveTextContent(
      '2026-remaster'
    );
    await expectNoA11yViolations(container);
  });
});
