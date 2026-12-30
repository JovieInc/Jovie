import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  SmartLinksProofSurface,
  SmartLinksSignUpProof,
} from './SmartLinksProofs';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly src: string }) => (
    <img alt={props.alt} src={props.src} />
  ),
}));

describe('SmartLinksProofSurface', () => {
  it('draws each shot from the demo catalog', async () => {
    const { container } = render(<SmartLinksProofSurface />);
    expect(screen.getByTestId('smart-links-cover-shown')).toHaveTextContent(
      /\d+D/
    );
    expect(screen.getByTestId('smart-links-out')).toHaveTextContent('Listen');

    const remembers = screen.getByTestId('smart-links-remembers');
    expect(remembers).toHaveTextContent('jov.ie/artist/night-ferry');
    expect(remembers).toHaveTextContent('jov.ie/artist/slow-weather');
    expect(within(remembers).getAllByText('In Apple Music')).toHaveLength(2);

    const library = screen.getByRole('list', {
      name: 'Releases, each with its own link',
    });
    expect(
      within(library)
        .getAllByRole('listitem')
        .map(row => row.textContent)
    ).toEqual([
      'Night FerrySingle, 2026jov.ie/artist/night-ferry',
      'Slow WeatherAlbum, 2026jov.ie/artist/slow-weather',
      'Glass CoastEP, 2026jov.ie/artist/glass-coast',
      'First FrostSingle, 2026jov.ie/artist/first-frost',
    ]);
    // Only the services Jovie finds by itself, beside the Spotify source.
    for (const row of within(library).getAllByRole('listitem')) {
      expect(
        [...row.querySelectorAll('[data-dsp-icon]')].map(icon =>
          icon.getAttribute('data-dsp-icon')
        )
      ).toEqual(['spotify', 'apple_music', 'deezer']);
    }
    await expectNoA11yViolations(container);
  });

  it('shows the countdown on the draft sign-up proof', () => {
    const { container } = render(<SmartLinksSignUpProof />);
    expect(container).toHaveTextContent(/\d+D/);
  });
});
