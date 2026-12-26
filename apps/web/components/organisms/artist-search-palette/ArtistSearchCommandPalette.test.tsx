import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { requireDspDisplayName } from '@/lib/dsp-registry';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import { ArtistSearchCommandPalette } from './ArtistSearchCommandPalette';

const searchState = vi.hoisted(() => ({ value: 'idle' }));

vi.mock('@/lib/queries', () => ({
  useArtistSearchQuery: () => ({
    results: [],
    state: searchState.value,
    error: null,
    query: '',
    isPending: false,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
  }),
  useAppleMusicArtistSearchQuery: () => ({
    results: [],
    state: 'idle',
    error: null,
    query: '',
    isPending: false,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
  }),
}));

describe('ArtistSearchCommandPalette', () => {
  it('announces loading outside the option list', async () => {
    searchState.value = 'loading';
    try {
      render(
        <ArtistSearchCommandPalette
          open
          onOpenChange={vi.fn()}
          provider='spotify'
          onArtistSelect={vi.fn()}
        />
      );
      const status = await screen.findByRole('status', {
        name: 'Loading Search Results',
      });
      expect(screen.getByRole('listbox')).not.toContainElement(status);
    } finally {
      searchState.value = 'idle';
    }
  });

  it('renders the search and manual link fields with no axe violations', async () => {
    render(
      <ArtistSearchCommandPalette
        open
        onOpenChange={vi.fn()}
        provider='spotify'
        onArtistSelect={vi.fn()}
      />
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByLabelText('Search Spotify artists')
    ).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText('Spotify artist link')
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Connect' })
    ).toBeDisabled();

    await expectNoA11yViolations(dialog);
  });

  it('names the Apple Music search from the DSP registry', async () => {
    render(
      <ArtistSearchCommandPalette
        open
        onOpenChange={vi.fn()}
        provider='apple_music'
        onArtistSelect={vi.fn()}
      />
    );

    const label = requireDspDisplayName('apple_music');
    expect(
      within(await screen.findByRole('dialog')).getByLabelText(
        `Search ${label} artists`
      )
    ).toBeInTheDocument();
  });
});

describe('ArtistSearchCommandPalette manual link', () => {
  it('submits a pasted Spotify artist link', async () => {
    const user = userEvent.setup();
    const onArtistSelect = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <ArtistSearchCommandPalette
        open
        onOpenChange={onOpenChange}
        provider='spotify'
        onArtistSelect={onArtistSelect}
      />
    );

    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Spotify artist link'),
      'https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Connect' }));

    expect(onArtistSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: '0OdUWJ0sBjDrqHygGUXeCF' })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings(
      'components/organisms/artist-search-palette/ArtistSearchCommandPalette.tsx'
    )
  ).toEqual(['seed', 'group/muted', 'artist.id']);
});
