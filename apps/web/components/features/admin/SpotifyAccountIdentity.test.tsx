import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  getSpotifyAccountLabel,
  SpotifyAccountIdentity,
} from './SpotifyAccountIdentity';

describe('SpotifyAccountIdentity', () => {
  it('uses one deterministic label precedence across surfaces', () => {
    expect(
      getSpotifyAccountLabel({
        displayName: 'Jovie Artist',
        handle: 'ignored',
        accountId: 'ignored',
      })
    ).toBe('Jovie Artist');
    expect(getSpotifyAccountLabel({ handle: '@jovie' })).toBe('@jovie');
    expect(getSpotifyAccountLabel({ accountId: 'spotify-1' })).toBe(
      'spotify-1'
    );
  });

  it('renders the shared identity primitive', () => {
    render(<SpotifyAccountIdentity displayName='Jovie Artist' />);
    const identity = screen.getByTestId('spotify-account-identity');
    expect(identity).toHaveTextContent('Jovie Artist');
    expect(identity).toHaveTextContent('Spotify Jovie Artist');
    expect(identity.querySelector('[data-dsp-badge-stack]')).toHaveTextContent(
      'Spotify'
    );
  });
});
