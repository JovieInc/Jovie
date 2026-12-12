import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/media-canvas-types';
import { ArtworkStage } from './ArtworkStage';

const item: MediaCanvasItem = {
  kind: 'image',
  src: '/img/demo-artists/ivo-lindqvist/first-frost.webp',
  alt: 'Synthetic landscape',
};

describe('ArtworkStage', () => {
  it('starts fit and enables 100% zoom after the image loads', async () => {
    const zoomToggleRef = { current: null as (() => void) | null };
    render(
      <ArtworkStage
        item={item}
        zoomToggleRef={zoomToggleRef}
        enableZoomShortcut={false}
      />
    );
    const artwork = screen.getByRole('img', { name: 'Synthetic landscape' });

    expect(screen.getByRole('button', { name: 'Fit' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.load(artwork);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '100%' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: '100%' }));

    expect(
      screen.getByRole('region', { name: 'Artwork at 100%' })
    ).toBeVisible();
    expect(screen.getByRole('button', { name: '100%' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('makes the artwork keyboard reachable when the shortcut is enabled', async () => {
    const zoomToggleRef = { current: null as (() => void) | null };
    render(
      <ArtworkStage
        item={item}
        zoomToggleRef={zoomToggleRef}
        enableZoomShortcut
      />
    );

    expect(
      screen.getByRole('region', { name: 'Artwork Preview' })
    ).toHaveAttribute('tabindex', '0');
  });
});
