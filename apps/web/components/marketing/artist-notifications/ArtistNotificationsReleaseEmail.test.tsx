import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

describe('release email', () => {
  it('shows the template that is sent, inert and without scripts', () => {
    const { container } = render(<ArtistNotificationsReleaseEmail />);
    const frame = container.querySelector('iframe');

    expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');
    expect(frame?.closest('[inert]')).not.toBeNull();
    expect(frame?.getAttribute('srcdoc')).toContain(
      'Ivo Lindqvist just launched new music'
    );
    expect(
      screen.getByRole('img', { name: /Night Ferry is out now/ })
    ).toBeInTheDocument();
  });
});
