import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PresenceIdentityPhoto } from './PresenceIdentityPhoto';

describe('PresenceIdentityPhoto', () => {
  it.each(['profile', 'generic'])(
    'never paints a background behind the %s avatar frame',
    kind => {
      const { container } = render(
        <PresenceIdentityPhoto
          artistName='Vale Orchard'
          subject={{
            kind,
            platform: 'shazam',
            label: 'Shazam',
            handle: 'tim-white',
            url: 'https://www.shazam.com/artist/tim-white',
            monitoringState: 'monitored',
          }}
        />
      );

      // A background on the unrounded frame shows as a square behind the
      // circle/artwork on highlighted rows.
      const frame = container.querySelector('[data-slot="app-avatar-frame"]');
      expect(frame).not.toBeNull();
      expect(frame?.className).not.toMatch(/(^|\s)bg-/);
    }
  );
  it('renders Venmo compact rows with an empty ring', () => {
    const { getByTestId } = render(
      <PresenceIdentityPhoto
        size='sm'
        artistName='Browse Ready User'
        subject={{
          kind: 'social',
          platform: 'venmo',
          label: 'Tip on Venmo',
          handle: '@browse-ready-user',
          url: 'https://venmo.com/browse-ready-user',
          monitoringState: 'active',
        }}
      />
    );
    expect(getByTestId('presence-empty-photo')).toHaveClass(
      'size-6',
      'border-dotted'
    );
  });

  it('keeps OG artwork out of the compact portrait slot and exposes its provenance', () => {
    const { getByTestId } = render(
      <PresenceIdentityPhoto
        size='sm'
        artistName='Tim'
        subject={{
          kind: 'dsp',
          platform: 'tidal',
          label: 'Tim',
          handle: null,
          url: 'https://tidal.com/artist/1',
          monitoringState: 'active',
          identityPhoto: {
            url: 'https://resources.tidal.com/artwork.jpg',
            source: 'public_metadata',
            kind: 'generic',
            verified: false,
            observedAt: null,
            freshness: 'unknown',
          },
        }}
      />
    );
    const photo = getByTestId('presence-identity-photo');
    expect(photo).toHaveAttribute('data-photo-kind', 'generic');
    expect(photo.querySelector('img')).toBeNull();
    expect(getByTestId('presence-empty-photo')).toHaveClass('border-dotted');
    expect(photo).not.toHaveTextContent('T');
    expect(photo).toHaveAttribute(
      'aria-label',
      'No profile photo for Tim on Tidal'
    );
  });

  it('restores the empty ring when a compact portrait fails', () => {
    const { getByTestId, queryByTestId } = render(
      <PresenceIdentityPhoto
        size='sm'
        artistName='Vale Orchard'
        subject={{
          kind: 'dsp',
          platform: 'spotify',
          label: 'Spotify',
          handle: null,
          url: 'https://open.spotify.com/artist/1',
          monitoringState: 'active',
          identityPhoto: {
            url: 'https://i.scdn.co/image/portrait.jpg',
            source: 'connector',
            kind: 'profile',
            verified: true,
            observedAt: null,
            freshness: 'unknown',
          },
        }}
      />
    );
    expect(getByTestId('presence-identity-photo')).toHaveAttribute(
      'data-photo-kind',
      'profile'
    );
    expect(queryByTestId('presence-empty-photo')).toBeNull();
    const frame = getByTestId('presence-identity-photo');
    const image = frame.querySelector('img');
    if (!image) throw new Error('Missing portrait');
    fireEvent.error(image);
    expect(getByTestId('presence-empty-photo')).toBeVisible();
    expect(frame).toHaveAttribute('data-photo-kind', 'missing');
  });
  it.each([
    ['website', 'example'],
    ['authority', 'wikipedia'],
  ])('gives a compact %s row an empty ring', (kind, platform) => {
    const { getByTestId } = render(
      <PresenceIdentityPhoto
        size='sm'
        artistName='Tim'
        subject={{
          kind,
          platform,
          label: 'Tim',
          handle: null,
          url: 'https://example.com',
          monitoringState: 'active',
        }}
      />
    );
    expect(getByTestId('presence-empty-photo')).toBeEmptyDOMElement();
  });
});
