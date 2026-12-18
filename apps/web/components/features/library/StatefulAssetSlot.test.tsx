import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LibraryMediaViewerScope } from '@/app/app/(shell)/library/LibraryMediaViewer';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import {
  LIBRARY_WORK_FIXTURE_RELEASE_ID,
  LIBRARY_WORK_FIXTURE_VERSIONS,
} from '@/lib/screen-cert/library-work-versions-fixture';
import { LibraryFilesPanel } from './LibraryFilesPanel';
import { StatefulAssetSlot } from './StatefulAssetSlot';

vi.mock('@/lib/audio/decode-waveform-peaks', () => ({
  decodeWaveformPeaks: vi
    .fn()
    .mockResolvedValue({ peaks: [0.4, 0.8], durationMs: 120_000 }),
  isAudioPreviewError: () => false,
}));

const baseSlot = {
  cardinality: 'single' as const,
  acquireMode: 'file' as const,
  testIdPrefix: 'library-artwork',
  objectTitle: 'Artwork',
  acquireLabel: 'Drop artwork',
  accept: 'image/jpeg',
};

describe('StatefulAssetSlot', () => {
  it('shows a drop zone only when the single-file slot is empty', () => {
    render(
      <StatefulAssetSlot
        kind='artwork'
        occupancy='empty'
        {...baseSlot}
        onFile={vi.fn()}
      />
    );
    expect(screen.getByTestId('library-artwork-dropzone')).toBeInTheDocument();
    expect(screen.queryByTestId('library-artwork-object')).toBeNull();
  });

  it('renders populated object UI with secondary replace and no drop zone', () => {
    const onFile = vi.fn();
    render(
      <StatefulAssetSlot
        kind='artwork'
        occupancy='populated'
        {...baseSlot}
        previewSrc='https://cdn.example.com/art.jpg'
        onFile={onFile}
      />
    );
    expect(screen.queryByTestId('library-artwork-dropzone')).toBeNull();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(screen.getByLabelText('Replace')).toHaveClass('sr-only');
    fireEvent.change(screen.getByLabelText('Replace'), {
      target: {
        files: [new File(['art'], 'cover.jpg', { type: 'image/jpeg' })],
      },
    });
    expect(onFile).toHaveBeenCalledTimes(1);
  });

  it('keeps add secondary on populated stems', () => {
    render(
      <StatefulAssetSlot
        kind='stems'
        occupancy='populated'
        cardinality='multi'
        acquireMode='action'
        testIdPrefix='library-stems'
        objectTitle='2 stem files'
        acquireLabel='Add stems'
        addHref='/app/releases/release-1/downloads'
      />
    );
    expect(screen.queryByTestId('library-stems-dropzone')).toBeNull();
    expect(screen.getByTestId('library-stems-add')).toHaveAttribute(
      'href',
      '/app/releases/release-1/downloads'
    );
  });
});

describe('LibraryFilesPanel', () => {
  const asset = (overrides: Partial<LibraryReleaseAsset> = {}) =>
    ({
      id: 'release-1',
      title: 'Take Me Over',
      artworkUrl: 'https://cdn.example.com/artwork.jpg',
      hasArtwork: true,
      ...overrides,
    }) as LibraryReleaseAsset;

  it('renders a flat list of real files and never empty media sections', () => {
    render(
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

    const list = screen.getByTestId('library-files-list');
    expect(list).toHaveTextContent('master.mp3');
    expect(list).toHaveTextContent('Private recording');
    expect(list).toHaveTextContent('artwork.jpg');
    expect(list).toHaveTextContent('Published artwork');
    expect(list).toHaveTextContent('stems.zip');
    expect(list).toHaveTextContent('Restricted');
    expect(screen.queryByTestId('library-add-download-acquisition')).toBeNull();
    expect(screen.queryByText('Video')).toBeNull();
    expect(screen.queryByText('Documents')).toBeNull();
    expect(screen.queryByText('Stems')).toBeNull();
  });

  it('links the focused script itself to its editor, not the collection', () => {
    const href = '/app/library?document=script-1';
    render(
      <LibraryFilesPanel
        asset={asset({
          id: 'document-script-1',
          itemKind: 'document',
          artworkUrl: null,
          hasArtwork: false,
          title: 'Opening scene',
          primaryActionHref: href,
          documentStage: 'private_draft',
        })}
        downloads={[]}
      />
    );
    fireEvent.click(
      screen.getByTestId('library-file-document:document-script-1')
    );
    expect(screen.getByRole('link', { name: /Opening scene/ })).toHaveAttribute(
      'href',
      href
    );
    expect(screen.queryByText(/Open documents/i)).not.toBeInTheDocument();
  });

  it('offers ONE Attach File control instead of a button per media type', () => {
    render(<LibraryFilesPanel asset={asset()} downloads={[]} />);

    const attach = screen.getByTestId('library-attach-file');
    expect(attach).toHaveTextContent('Attach File');
    expect(attach).toHaveAttribute('aria-keyshortcuts', 'Meta+U');
    expect(screen.queryByText('Add File')).toBeNull();
    expect(screen.queryByTestId('library-add-audio-acquisition')).toBeNull();
    expect(screen.queryByTestId('library-add-video-acquisition')).toBeNull();
    expect(screen.queryByText('No files attached yet.')).toBeNull();
    expect(screen.getByTestId('library-attach-file-input')).not.toHaveAttribute(
      'accept'
    );
  });

  it('opens the picker once when the inspector requests attach (Cmd+U)', () => {
    const click = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const onHandled = vi.fn();
    try {
      render(
        <LibraryFilesPanel
          asset={asset()}
          downloads={[]}
          attachRequested
          onAttachRequestHandled={onHandled}
        />
      );
      expect(click).toHaveBeenCalledTimes(1);
      expect(onHandled).toHaveBeenCalledTimes(1);
    } finally {
      click.mockRestore();
    }
  });

  it('routes a dropped audio file to the audio upload without a type button', () => {
    const upload = vi
      .spyOn(globalThis, 'fetch')
      .mockReturnValue(new Promise<Response>(() => undefined));
    try {
      render(<LibraryFilesPanel asset={asset()} downloads={[]} />);
      const file = new File(['audio'], 'master.mp3', { type: 'audio/mpeg' });

      fireEvent.drop(screen.getByTestId('library-files-panel'), {
        dataTransfer: { files: [file], types: ['Files'] },
      });

      expect(screen.getByTestId('library-file-detail')).toBeInTheDocument();
      expect(screen.getByTestId('library-audio-dropzone')).toBeInTheDocument();
    } finally {
      upload.mockRestore();
    }
  });

  it('attaches a pasted image as artwork and shows it attaching in place', () => {
    const upload = vi
      .spyOn(globalThis, 'fetch')
      .mockReturnValue(new Promise<Response>(() => undefined));
    try {
      render(
        <LibraryFilesPanel
          asset={asset({ artworkUrl: null, hasArtwork: false })}
          downloads={[]}
        />
      );
      const paste = new Event('paste', { bubbles: true }) as ClipboardEvent;
      Object.defineProperty(paste, 'clipboardData', {
        value: {
          files: [new File(['art'], 'cover.png', { type: 'image/png' })],
        },
      });
      document.body.dispatchEvent(paste);

      expect(upload).toHaveBeenCalledWith(
        '/api/images/artwork/upload?releaseId=release-1',
        expect.objectContaining({ method: 'POST' })
      );
    } finally {
      upload.mockRestore();
    }
  });

  it('opens focused file detail with a Back path', async () => {
    render(
      <LibraryFilesPanel
        asset={asset({ previewUrl: 'https://cdn.example.com/master.mp3' })}
        downloads={[]}
      />
    );

    fireEvent.click(screen.getByTestId('library-file-audio:release-1'));
    expect(screen.getByTestId('library-file-detail')).toBeInTheDocument();
    expect(screen.getByTestId('library-audio-ready')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('library-file-back'));
    expect(screen.getByTestId('library-files-list')).toBeInTheDocument();
  });

  it('offers open actions for viewable artwork and video rows only', () => {
    const open = vi.fn();
    const work = asset({
      videoUrl: 'https://blob.example.com/canvas.mp4',
      previewUrl: 'https://cdn.example.com/master.mp3',
    });
    render(
      <LibraryMediaViewerScope value={open}>
        <LibraryFilesPanel asset={work} downloads={[]} />
      </LibraryMediaViewerScope>
    );

    // Row clicks still focus the file; the open action sits beside the row.
    expect(screen.getByTestId('library-file-artwork:release-1')).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Open artwork' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open video' }));
    expect(open.mock.calls).toEqual([
      [work, 'image'],
      [work, 'video'],
    ]);
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(2);
  });

  it('lists a release version stack under the Files list', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(LIBRARY_WORK_FIXTURE_VERSIONS), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <LibraryFilesPanel
            asset={asset({ id: LIBRARY_WORK_FIXTURE_RELEASE_ID })}
            downloads={[]}
          />
        </QueryClientProvider>
      );
      const section = await screen.findByTestId('library-file-versions');
      expect(screen.getByTestId('library-files-panel')).toContainElement(
        section
      );
      expect(section).toHaveTextContent('v3 · Master');
      expect(section).toHaveTextContent('Drums');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('offers Add Version under the stack and turns it off with the panel', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(LIBRARY_WORK_FIXTURE_VERSIONS), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    try {
      const work = asset({ id: LIBRARY_WORK_FIXTURE_RELEASE_ID });
      const client = new QueryClient();
      const { rerender } = render(
        <QueryClientProvider client={client}>
          <LibraryFilesPanel asset={work} downloads={[]} />
        </QueryClientProvider>
      );
      const row = await screen.findByTestId('library-add-version-row');
      expect(screen.getByTestId('library-file-versions')).toContainElement(row);
      expect(row).toBeEnabled();
      rerender(
        <QueryClientProvider client={client}>
          <LibraryFilesPanel asset={work} downloads={[]} disabled />
        </QueryClientProvider>
      );
      expect(screen.getByTestId('library-add-version-row')).toBeDisabled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('makes no versions request for a work without a uuid', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <LibraryFilesPanel asset={asset()} downloads={[]} />
        </QueryClientProvider>
      );
      expect(screen.queryByTestId('library-file-versions')).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('shows no open action for a linked YouTube video or outside a viewer', () => {
    const { rerender } = render(
      <LibraryMediaViewerScope value={vi.fn()}>
        <LibraryFilesPanel
          asset={asset({
            artworkUrl: null,
            hasVideoLinks: true,
            videoUrl: 'https://www.youtube.com/watch?v=yt1',
          })}
          downloads={[]}
        />
      </LibraryMediaViewerScope>
    );
    expect(screen.getByTestId('library-file-video:release-1')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();

    rerender(<LibraryFilesPanel asset={asset()} downloads={[]} />);
    expect(screen.queryByRole('button', { name: 'Open artwork' })).toBeNull();
  });

  it.each([false, true])(
    'keeps uploads bound to their work when switching during upload: %s',
    async switchWork => {
      const artworkUrl = 'https://cdn.example.com/uploaded.jpg';
      const emptyAsset = asset({ artworkUrl: null, hasArtwork: false });
      const response = Promise.withResolvers<Response>();
      const onArtworkUploaded = vi.fn();
      const upload = vi
        .spyOn(globalThis, 'fetch')
        .mockReturnValue(response.promise);
      try {
        const { rerender } = render(
          <LibraryFilesPanel
            asset={emptyAsset}
            downloads={[]}
            onArtworkUploaded={onArtworkUploaded}
          />
        );
        expect(screen.queryByTestId('library-artwork-dropzone')).toBeNull();
        fireEvent.change(screen.getByTestId('library-attach-file-input'), {
          target: {
            files: [new File(['art'], 'uploaded.jpg', { type: 'image/jpeg' })],
          },
        });
        expect(
          screen.getByTestId('library-attach-uploading')
        ).toHaveTextContent('Attaching uploaded.jpg');
        if (switchWork)
          rerender(
            <LibraryFilesPanel
              asset={{ ...emptyAsset, id: 'release-2' }}
              downloads={[]}
            />
          );
        response.resolve(Response.json({ artworkUrl }));
        await waitFor(() =>
          expect(onArtworkUploaded.mock.calls).toEqual([
            ['release-1', artworkUrl],
          ])
        );
        if (switchWork) {
          expect(screen.queryByText('uploaded.jpg')).toBeNull();
          expect(
            screen.queryByTestId('library-file-artwork:release-2')
          ).toBeNull();
          return;
        }
        expect(upload).toHaveBeenCalledWith(
          '/api/images/artwork/upload?releaseId=release-1',
          expect.objectContaining({ method: 'POST' })
        );
        const row = await screen.findByTestId('library-file-artwork:release-1');
        expect(row).toHaveTextContent('uploaded.jpg');
        expect(screen.queryByTestId('library-attach-uploading')).toBeNull();
        fireEvent.click(row);
        expect(screen.getByAltText('Artwork for Take Me Over')).toHaveAttribute(
          'src',
          artworkUrl
        );
      } finally {
        upload.mockRestore();
      }
    }
  );

  it('labels drag overlay with launch-not-drop copy (JOV-16575)', () => {
    const source = readFileSync(
      resolve(__dirname, './LibraryFilesPanel.tsx'),
      'utf8'
    );
    expect(source).toContain('Upload to attach');
  });
});
