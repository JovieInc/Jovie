import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReleaseArtworkImage } from './ReleaseArtworkImage';

describe('ReleaseArtworkImage', () => {
  it('contains the cover in the scale-aware artwork frame', () => {
    render(
      <ReleaseArtworkImage
        src='/img/demo-artists/ivo-lindqvist/rainy-window.webp'
        alt='Slow Weather cover art'
        size={48}
      />
    );
    const image = screen.getByRole('img', { name: 'Slow Weather cover art' });
    expect(image).toHaveClass('object-contain');
    const frame = image.closest('[data-artwork-frame]');
    expect(frame).toHaveAttribute('data-artwork-frame', 'thumbnail');
    expect(frame).toHaveClass('aspect-square', 'rounded-xs');
  });

  it('uses the hero radius for large covers', () => {
    render(<ReleaseArtworkImage src='/a.webp' alt='Cover' size={272} />);
    expect(
      screen.getByRole('img', { name: 'Cover' }).closest('[data-artwork-frame]')
    ).toHaveAttribute('data-artwork-frame', 'hero');
  });

  it('ships a fixed-size 1x/2x image, not every breakpoint width', () => {
    render(<ReleaseArtworkImage src='/a.webp' alt='Cover' size={40} />);
    const image = screen.getByRole('img', { name: 'Cover' });
    expect(image).toHaveAttribute('width', '40');
    expect(image).toHaveAttribute('height', '40');
    expect(image.getAttribute('srcset')?.split(',')).toHaveLength(2);
  });
});
