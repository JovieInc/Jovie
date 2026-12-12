import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getMediaCanvasTransportSnapshot,
  mediaCanvasTransport,
  resetAudioChromeSnapshot,
} from '@/components/organisms/audio-chrome-state';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { type MediaCanvasItem, MediaCanvasViewer } from './MediaCanvasViewer';

const pausePlaybackForInterruption = vi.fn();
const resumePlaybackAfterInterruption = vi.fn();

vi.mock(
  '@/components/organisms/release-sidebar/useTrackAudioPlayer',
  async importOriginal => {
    const mod =
      await importOriginal<
        typeof import('@/components/organisms/release-sidebar/useTrackAudioPlayer')
      >();
    return {
      ...mod,
      pausePlaybackForInterruption: () => pausePlaybackForInterruption(),
      resumePlaybackAfterInterruption: () => resumePlaybackAfterInterruption(),
    };
  }
);

const items: readonly MediaCanvasItem[] = [
  { kind: 'image', src: '/a.png', alt: 'First capture' },
  { kind: 'video', src: '/b.mp4', poster: '/b.jpg', alt: 'Walkthrough' },
  { kind: 'image', src: '/c.png', alt: 'Last capture' },
];

function Harness({
  start,
  gallery = items,
  imageZoomShortcuts = false,
}: {
  readonly start: number | null;
  readonly gallery?: readonly MediaCanvasItem[];
  readonly imageZoomShortcuts?: boolean;
}) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <MediaCanvasViewer
      items={gallery}
      index={index}
      onIndexChange={setIndex}
      onClose={() => setIndex(null)}
      imageZoomShortcuts={imageZoomShortcuts}
    />
  );
}

describe('MediaCanvasViewer', () => {
  afterEach(() => {
    resetAudioChromeSnapshot();
    pausePlaybackForInterruption.mockClear();
    resumePlaybackAfterInterruption.mockClear();
  });

  it('steps with arrow keys, clamps at both ends, and closes', () => {
    render(<Harness start={0} />);
    const dialog = screen.getByTestId('media-canvas-viewer');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAccessibleName('First capture (1 of 3)');

    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(dialog).toHaveAccessibleName('First capture (1 of 3)');

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(dialog).toHaveAccessibleName('Walkthrough (2 of 3)');
    expect(dialog.querySelector('video')).toHaveAttribute('src', '/b.mp4');

    // Arrow keys step items even when the video itself holds focus — the
    // dock is the transport, so the element has no native seeking.
    fireEvent.keyDown(dialog.querySelector('video') as HTMLVideoElement, {
      key: 'ArrowRight',
    });
    expect(dialog).toHaveAccessibleName('Last capture (3 of 3)');

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(dialog).toHaveAccessibleName('Last capture (3 of 3)');

    fireEvent.click(screen.getByRole('button', { name: 'Show First capture' }));
    expect(dialog).toHaveAccessibleName('First capture (1 of 3)');

    fireEvent.click(screen.getByRole('button', { name: 'Close Viewer' }));
    expect(screen.queryByTestId('media-canvas-viewer')).toBeNull();
  });

  it('closes on Escape', () => {
    render(<Harness start={0} />);
    fireEvent.keyDown(screen.getByTestId('media-canvas-viewer'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('media-canvas-viewer')).toBeNull();
  });

  it('reveals the current thumbnail and displays the actual gallery count', () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    const gallery = Array.from(
      { length: 17 },
      (_, index): MediaCanvasItem => ({
        kind: 'image',
        src: `/artwork-${index + 1}.png`,
        alt: `Artwork ${index + 1}`,
      })
    );

    try {
      render(<Harness gallery={gallery} start={14} />);
      const currentThumb = () =>
        within(
          screen.getByRole('region', { name: 'Media Thumbnails' })
        ).getByRole('button', { current: true });
      expect(screen.getByText('15 / 17')).toBeVisible();
      expect(scrollIntoView.mock.contexts).toContain(currentThumb());

      fireEvent.click(screen.getByRole('button', { name: 'Show Artwork 1' }));
      expect(screen.getByText('1 / 17')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
      expect(scrollIntoView.mock.contexts).toContain(currentThumb());

      fireEvent.click(screen.getByRole('button', { name: 'Show Artwork 17' }));
      expect(screen.getByText('17 / 17')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
      expect(scrollIntoView.mock.contexts).toContain(currentThumb());
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('fits artwork initially and resets 100% when stepping to another image', async () => {
    render(<Harness gallery={[items[0], items[2]]} start={0} />);

    const fit = screen.getByRole('button', { name: 'Fit' });
    const actual = screen.getByRole('button', { name: '100%' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading artwork');
    expect(fit).toHaveAttribute('aria-pressed', 'true');
    expect(actual).toBeDisabled();

    const artwork = screen.getByRole('img', { name: 'First capture' });
    fireEvent.load(artwork);
    await waitFor(() => expect(actual).toBeEnabled());
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(actual);
    expect(actual).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(screen.getByRole('region', { name: 'Artwork at 100%' })).getByRole(
        'img'
      )
    ).toBe(artwork);

    fireEvent.keyDown(actual, { key: 'ArrowRight' });
    expect(screen.getByRole('img', { name: 'Last capture' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Fit' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('toggles image zoom with Space only when the shortcut is enabled', async () => {
    render(<Harness gallery={[items[0]]} start={0} imageZoomShortcuts />);
    const artwork = screen.getByRole('img', { name: 'First capture' });
    fireEvent.load(artwork);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '100%' })).toBeEnabled()
    );

    fireEvent.keyDown(screen.getByRole('region', { name: 'Artwork Preview' }), {
      key: ' ',
    });
    expect(screen.getByRole('button', { name: '100%' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    fireEvent.keyDown(screen.getByRole('region', { name: 'Artwork at 100%' }), {
      key: ' ',
    });
    expect(screen.getByRole('button', { name: 'Fit' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('hides the thumbnail strip for a single asset', () => {
    render(<Harness gallery={[items[0]]} start={0} />);
    expect(
      screen.queryByRole('region', { name: 'Media Thumbnails' })
    ).toBeNull();
    expect(screen.getByText('1 / 1')).toBeVisible();
  });

  it('stays closed without an index', () => {
    render(<Harness start={null} />);
    expect(screen.queryByTestId('media-canvas-viewer')).toBeNull();
    expect(getMediaCanvasTransportSnapshot()).toBeNull();
  });

  it('has no axe violations on a photo or a video', async () => {
    const { rerender } = render(<Harness start={0} />);
    await expectNoA11yViolations(document.body);
    rerender(<Harness start={1} />);
    await expectNoA11yViolations(document.body);
  });

  it('registers a dock transport while open and unregisters on close', () => {
    render(<Harness start={0} />);
    expect(getMediaCanvasTransportSnapshot()).toMatchObject({
      title: 'First capture',
      index: 0,
      count: 3,
      isVideo: false,
      hasNext: true,
      hasPrevious: false,
    });

    // Dock next/previous step through photo and video items alike.
    act(() => mediaCanvasTransport.next());
    expect(screen.getByTestId('media-canvas-viewer')).toHaveAccessibleName(
      'Walkthrough (2 of 3)'
    );
    expect(getMediaCanvasTransportSnapshot()).toMatchObject({
      index: 1,
      isVideo: true,
    });
    act(() => mediaCanvasTransport.previous());
    expect(getMediaCanvasTransportSnapshot()).toMatchObject({ index: 0 });

    fireEvent.click(screen.getByRole('button', { name: 'Close Viewer' }));
    expect(getMediaCanvasTransportSnapshot()).toBeNull();
  });

  it('drives the video through the transport and pauses the audio track', () => {
    // jsdom's `paused`/`ended` getters ignore dispatched events, so the
    // play/pause spies pin the property per-instance to keep sync() honest.
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(function (this: HTMLMediaElement) {
        Object.defineProperty(this, 'paused', {
          value: false,
          configurable: true,
        });
        this.dispatchEvent(new Event('play'));
        return Promise.resolve();
      });
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(function (this: HTMLMediaElement) {
        Object.defineProperty(this, 'paused', {
          value: true,
          configurable: true,
        });
        this.dispatchEvent(new Event('pause'));
      });
    try {
      render(<Harness start={1} />);
      const video = screen
        .getByTestId('media-canvas-viewer')
        .querySelector('video') as HTMLVideoElement;
      const transport = screen.getByTestId('media-canvas-transport');

      // Play via the dock-facing transport command → video plays and the
      // audio track takes an interruption hold (single playback owner).
      act(() => mediaCanvasTransport.toggle());
      expect(play).toHaveBeenCalled();
      expect(pausePlaybackForInterruption).toHaveBeenCalledTimes(1);
      expect(getMediaCanvasTransportSnapshot()?.isPlaying).toBe(true);

      // Pause via the in-canvas transport bar releases the hold.
      fireEvent.click(
        transport.querySelector('button[aria-label="Pause video"]') ??
          screen.getByRole('button', { name: 'Pause video' })
      );
      expect(pause).toHaveBeenCalled();
      expect(resumePlaybackAfterInterruption).toHaveBeenCalledTimes(1);
      expect(getMediaCanvasTransportSnapshot()?.isPlaying).toBe(false);
      expect(video.paused).toBe(true);
    } finally {
      play.mockRestore();
      pause.mockRestore();
    }
  });
});

describe('MediaCanvasViewer undecodable media', () => {
  afterEach(() => {
    resetAudioChromeSnapshot();
  });

  it('replaces a video the browser cannot decode with a message and the original', () => {
    render(<Harness start={1} />);
    const dialog = screen.getByTestId('media-canvas-viewer');
    fireEvent.error(dialog.querySelector('video') as HTMLVideoElement);

    expect(dialog.querySelector('video')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This video can’t play in this browser.'
    );
    expect(
      screen.getByRole('link', { name: 'Download original' })
    ).toHaveAttribute('href', '/b.mp4');

    // Other items still render normally.
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByRole('img', { name: 'Last capture' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when an image fails to load', async () => {
    render(<Harness start={0} />);
    const dialog = screen.getByTestId('media-canvas-viewer');
    fireEvent.error(within(dialog).getByRole('img', { name: 'First capture' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This image can’t be shown here.'
    );
    await expectNoA11yViolations(document.body);
  });
});

describe('MediaCanvasViewer play glyph', () => {
  it('draws the play triangle through PlayIcon (JOV-12568)', () => {
    const source = readFileSync(
      resolve(__dirname, './MediaCanvasViewer.tsx'),
      'utf8'
    );

    expect(source).toContain('<PlayIcon');
    expect(source).toContain("from '@/components/atoms/PlayIcon'");
    expect(source).not.toContain('translate-x-px');
  });
});
