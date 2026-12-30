import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseArtworkThumb } from './ReleaseArtworkThumb';

describe('ReleaseArtworkThumb', () => {
  it('renders the real artwork image when a src is provided', async () => {
    const { container } = render(
      <ReleaseArtworkThumb
        src='https://example.com/art.jpg'
        alt='Midnight Drive'
      />
    );

    expect(screen.getByAltText('Midnight Drive')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('fills its column when fluid, with no fixed size of its own', () => {
    const { container } = render(
      <ReleaseArtworkThumb src={null} alt='Midnight Drive' size={160} fluid />
    );
    const frame = container.querySelector('[data-artwork-frame]');
    expect(frame).toHaveClass('aspect-square', 'w-full');
    expect(frame).not.toHaveAttribute('style');
  });

  it('falls back to the banned-icon-safe AudioLines glyph without a src', async () => {
    const { container } = render(
      <ReleaseArtworkThumb src={null} alt='Midnight Drive' />
    );

    const icon = container.querySelector('[data-artwork-fallback-icon]');
    expect(icon).toHaveClass('lucide-audio-lines');
    expect(icon).not.toHaveClass('lucide-disc-3');
    await expectNoA11yViolations(container);
  });
});
