import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArtistSearchState, SpotifyArtistResult } from '@/lib/queries';
import { WaitlistSpotifySearch } from './WaitlistSpotifySearch';

const ARTISTS: SpotifyArtistResult[] = [
  {
    id: 'neon-harbor',
    name: 'Neon Harbor',
    url: 'https://open.spotify.com/artist/neon-harbor',
    popularity: 40,
  },
  {
    id: 'neon-harbour',
    name: 'Neon Harbour',
    url: 'https://open.spotify.com/artist/neon-harbour',
    popularity: 10,
  },
];

const mockHookReturn = {
  results: [] as SpotifyArtistResult[],
  state: 'idle' as ArtistSearchState,
  search: vi.fn(),
  clear: vi.fn(),
};

vi.mock('@/lib/queries', () => ({
  useArtistSearchQuery: () => mockHookReturn,
}));

describe('WaitlistSpotifySearch focus', () => {
  it.each(['success', 'empty'] as const)(
    'clears active navigation on blur and preserves the query with %s results',
    async state => {
      mockHookReturn.state = state;
      mockHookReturn.results = state === 'success' ? ARTISTS : [];
      Element.prototype.scrollIntoView = vi.fn();
      const onUrlChange = vi.fn();
      const onArtistNameChange = vi.fn();
      const user = userEvent.setup();
      render(
        <WaitlistSpotifySearch
          spotifyUrl=''
          onUrlChange={onUrlChange}
          onArtistNameChange={onArtistNameChange}
          fieldErrors={{}}
          isSubmitting={false}
          isHydrating
          setInputRef={vi.fn()}
        />
      );

      const search = screen.getByRole('combobox', {
        name: 'Search Spotify artists',
      });
      await user.type(search, 'neon');
      await user.keyboard('{ArrowDown}');

      const listbox = screen.getByRole('listbox', {
        name: 'Spotify Artist Results',
      });
      const option = screen.getByRole('option', {
        name: state === 'success' ? /^Neon Harbor/ : 'Manually add URL',
      });
      expect(listbox).toHaveAttribute('tabindex', '-1');
      expect(listbox).toHaveAttribute('size', state === 'success' ? '3' : '2');
      expect(listbox).toContainElement(option);
      expect(search).toHaveAttribute('aria-activedescendant', option.id);
      expect(listbox).toHaveValue(
        state === 'success' ? 'neon-harbor' : '__manual__'
      );

      act(() => search.blur());
      fireEvent.mouseEnter(
        screen.getByRole('button', { name: /Manually add URL/ })
      );
      expect(search).not.toHaveAttribute('aria-activedescendant');
      await waitFor(() => expect(listbox).not.toBeInTheDocument());
      expect(search).not.toHaveAttribute('aria-controls');
      expect(search).toHaveValue('neon');
      expect(onUrlChange).not.toHaveBeenCalled();
      expect(onArtistNameChange).not.toHaveBeenCalled();

      act(() => search.focus());
      expect(search).toHaveAttribute('aria-expanded', 'true');
      expect(search).not.toHaveAttribute('aria-activedescendant');
    }
  );
});
