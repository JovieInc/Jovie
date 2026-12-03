import { fireEvent, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLibraryTakeAssets } from '@/app/app/(shell)/library/library-take-assets';
import { buildAsset } from './library-surface-fixtures';
import { renderLibrary } from './library-surface-render';

Element.prototype.scrollIntoView = vi.fn();

vi.mock('@/contexts/FounderDoorContext', () => ({
  useFounderDoor: () => ({ chatMode: undefined }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/image', () => ({
  default: (
    props: ComponentProps<'img'> & { readonly unoptimized?: boolean }
  ) => {
    const { unoptimized: _unoptimized, ...imgProps } = props;
    return <img alt='' {...imgProps} />;
  },
}));

vi.mock('@/app/app/(shell)/dashboard/releases/actions', () => ({
  archiveLibraryRelease: vi.fn().mockResolvedValue({ success: true }),
  restoreRelease: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/app/app/(shell)/library/actions', () => ({
  archiveLibraryMerchCard: vi.fn().mockResolvedValue({ success: true }),
  restoreLibraryMerchCard: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/queries/useReleaseMutations', () => ({
  useSyncReleasesFromSpotifyMutation: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
}));

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: () => ({
    playbackState: {
      activeTrackId: null,
      isPlaying: false,
      playbackStatus: 'idle',
      lastErrorReason: null,
      currentTime: 0,
      duration: 0,
      trackTitle: null,
      releaseTitle: null,
      artistName: null,
      artworkUrl: null,
      hasLyrics: false,
    },
    toggleTrack: vi.fn().mockResolvedValue(undefined),
    seek: vi.fn(),
    stop: vi.fn(),
    onError: vi.fn(() => () => undefined),
  }),
  pausePlaybackForInterruption: vi.fn(),
  resumePlaybackAfterInterruption: vi.fn(),
}));

const [take] = buildLibraryTakeAssets(
  [
    {
      takeId: 'abc',
      takeNumber: 1,
      title: 'Intro',
      kind: 'promo',
      source: 'script',
      durationMs: 9_000,
      kept: false,
      createdAt: '2026-04-27T00:00:00.000Z',
      mediaUrl: '/api/teleprompter/takes/abc/media',
    },
  ],
  'Tim White'
);

const release = buildAsset({
  videoUrl: 'https://blob.example.com/canvas.mp4',
});
const other = buildAsset({
  id: 'release-2',
  title: 'Second Light',
  artworkUrl: 'https://cdn.example.com/second.jpg',
  releaseDate: '2026-03-01T00:00:00.000Z',
});
const youtube = buildAsset({
  id: 'youtube-1',
  itemKind: 'video',
  title: 'Live at the Roxy',
  source: { provider: 'youtube', canonicalId: 'yt1' },
  artworkUrl: 'https://i.ytimg.com/vi/yt1/hqdefault.jpg',
  videoUrl: 'https://www.youtube.com/watch?v=yt1',
});

function openInspector(title: string) {
  fireEvent.click(screen.getByRole('radio', { name: 'Grid View' }));
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp(`View ${title}`, 'u') })
  );
  return within(screen.getByTestId('library-asset-drawer'));
}

describe('Work media viewer', () => {
  const originalShowModal = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;

  beforeEach(() => {
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement
    ) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement
    ) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    });
  });

  afterEach(() => {
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
  });

  it('opens the inspector artwork full-canvas and steps through visible media', () => {
    if (!take) throw new Error('take fixture missing');
    renderLibrary([release, other, youtube, take]);
    const drawer = openInspector('Take Me Over');

    const viewer = screen.getByTestId('media-canvas-viewer');
    expect(viewer).not.toHaveAttribute('open');

    fireEvent.click(drawer.getByRole('button', { name: 'Open artwork' }));

    expect(viewer).toHaveAttribute('open');
    // Release artwork, its canvas video, the second release and the take;
    // the YouTube item has no direct file and is left out.
    expect(viewer).toHaveAccessibleName('Artwork for Take Me Over (1 of 4)');

    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(viewer).toHaveAccessibleName(
      'Canvas video for Take Me Over (2 of 4)'
    );

    // Escape belongs to the viewer: it closes the canvas and leaves the
    // inspector open behind it.
    fireEvent.keyDown(viewer, { key: 'Escape' });
    expect(viewer).not.toHaveAttribute('open');
    expect(screen.getByTestId('library-asset-drawer')).toHaveAttribute(
      'aria-hidden',
      'false'
    );

    fireEvent.click(drawer.getByRole('button', { name: 'Open artwork' }));
    fireEvent.click(
      within(viewer).getByRole('button', { name: 'Close Viewer' })
    );
    expect(viewer).not.toHaveAttribute('open');
    expect(screen.getByTestId('library-asset-drawer')).toHaveAttribute(
      'aria-hidden',
      'false'
    );
  });

  it('opens a direct video from the Files tab without changing row clicks', () => {
    renderLibrary([release, other]);
    const drawer = openInspector('Take Me Over');
    fireEvent.click(drawer.getByRole('tab', { name: 'Files' }));

    fireEvent.click(drawer.getByRole('button', { name: 'Open video' }));

    const viewer = screen.getByTestId('media-canvas-viewer');
    expect(viewer).toHaveAttribute('open');
    expect(viewer).toHaveAccessibleName(
      'Canvas video for Take Me Over (2 of 3)'
    );
    expect(viewer.querySelector('video')).toHaveAttribute(
      'src',
      'https://blob.example.com/canvas.mp4'
    );
  });

  it('keeps a YouTube item thumbnail a plain frame', () => {
    renderLibrary([youtube]);
    const drawer = openInspector('Live at the Roxy');

    expect(
      drawer.queryByRole('button', { name: /^Open (artwork|video)$/u })
    ).not.toBeInTheDocument();
  });
});
