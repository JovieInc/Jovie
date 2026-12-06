import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAudioChromeSnapshot } from '@/components/organisms/audio-chrome-state';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { VideoAttachmentChip } from './VideoAttachmentChip';

const url =
  'https://store.public.blob.vercel-storage.com/jovie/files/chat/u/clip.mp4';

describe('VideoAttachmentChip', () => {
  afterEach(() => {
    resetAudioChromeSnapshot();
  });

  it('opens the video in the media canvas, playing the uploaded file', async () => {
    const { container } = render(
      <VideoAttachmentChip url={url} name='Studio take.mp4' />
    );
    await expectNoA11yViolations(container);
    expect(screen.queryByTestId('media-canvas-viewer')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Play video: Studio take.mp4' })
    );

    const viewer = await screen.findByTestId('media-canvas-viewer');
    expect(viewer).toHaveAttribute('role', 'dialog');
    expect(viewer.querySelector('video')).toHaveAttribute('src', url);

    fireEvent.click(screen.getByRole('button', { name: 'Close Viewer' }));
    expect(screen.queryByTestId('media-canvas-viewer')).toBeNull();
  });

  it('falls back to a plain label when the name is missing', () => {
    render(
      <VideoAttachmentChip url='https://store.public.blob.vercel-storage.com/' />
    );
    expect(
      screen.getByRole('button', { name: /^Play video: / })
    ).toBeInTheDocument();
  });
});
