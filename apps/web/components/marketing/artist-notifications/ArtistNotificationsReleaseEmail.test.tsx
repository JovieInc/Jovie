import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

describe('release email', () => {
  it('shows the template that is sent, inert and without scripts', async () => {
    const { container } = render(<ArtistNotificationsReleaseEmail />);
    const host = container.querySelector('.an-email__frame');

    expect(host?.closest('[inert]')).not.toBeNull();
    await waitFor(() =>
      expect(host?.shadowRoot).toHaveTextContent(
        'Ivo Lindqvist just launched new music'
      )
    );
    expect(host?.shadowRoot?.querySelector('script')).toBeNull();
    expect(
      screen.getByRole('img', { name: /Night Ferry is out now/ })
    ).toBeInTheDocument();
  });
});
