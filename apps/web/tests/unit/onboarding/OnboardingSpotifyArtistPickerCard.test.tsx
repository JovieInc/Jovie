import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingSpotifyArtistPickerCard } from '@/components/features/onboarding/OnboardingToolArtifacts';
import { fastRender } from '@/tests/utils/fast-render';

const mocks = vi.hoisted(() => ({
  artistSearch: {
    results: [] as Array<{
      id: string;
      name: string;
      url: string;
      imageUrl?: string;
      followers?: number;
      popularity: number;
    }>,
    state: 'idle',
    error: null as string | null,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
    query: '',
    isPending: false,
  },
}));

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => mocks.artistSearch,
}));

describe('OnboardingSpotifyArtistPickerCard match guard', () => {
  beforeEach(() => {
    mocks.artistSearch.results = [];
    mocks.artistSearch.state = 'idle';
    mocks.artistSearch.error = null;
    mocks.artistSearch.search.mockClear();
    mocks.artistSearch.searchImmediate.mockClear();
    mocks.artistSearch.clear.mockClear();
    mocks.artistSearch.query = 'Test Artist';
    mocks.artistSearch.isPending = false;
  });

  it('offers None of These when artist results are present', () => {
    mocks.artistSearch.results = [
      {
        id: 'artist-1',
        name: 'Test Artist',
        url: 'https://open.spotify.com/artist/artist-1',
        followers: 12_300,
        popularity: 48,
      },
    ];
    const onNoneOfThese = vi.fn();
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Test Artist' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );

    // The list, search and None of These sit behind Not Me.
    expect(screen.queryByRole('button', { name: 'None of These' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Not Me' }));
    expect(screen.getByDisplayValue('Test Artist')).toBeDefined();
    expect(screen.getByText('Use')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'None of These' }));
    expect(onNoneOfThese).toHaveBeenCalled();
  });

  it('skips proposal and lists candidates when a lookalike tops the search', () => {
    mocks.artistSearch.query = 'Billie Eilish';
    mocks.artistSearch.results = [
      {
        id: 'lookalike',
        name: "Billie Eilish O'Connell",
        url: 'https://open.spotify.com/artist/lookalike',
        followers: 4_200,
        popularity: 12,
      },
      {
        id: 'billie',
        name: 'Billie Eilish',
        url: 'https://open.spotify.com/artist/billie',
        followers: 90_000_000,
        popularity: 100,
      },
    ];
    const onSelectArtist = vi.fn();
    const onNoneOfThese = vi.fn();
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Billie Eilish' }}
        onSelectArtist={onSelectArtist}
        onNoneOfThese={onNoneOfThese}
      />
    );

    expect(screen.queryByTestId('onboarding-artist-confirm')).toBeNull();
    expect(screen.queryByText('Is This You?')).toBeNull();
    const picker = screen.getByTestId('onboarding-artist-picker');
    expect(picker.getAttribute('data-mode')).toBe('disambiguate');
    expect(picker.getAttribute('data-match-reason')).toBe(
      'lookalike_dominance'
    );
    expect(
      screen.getByText(/Check the name and photo before choosing a match/i)
    ).toBeDefined();
    expect(screen.getByText('Exact name · 90M followers')).toBeDefined();
    expect(screen.getAllByText('Use')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'None of These' }));
    expect(onNoneOfThese).toHaveBeenCalled();
    expect(onSelectArtist).not.toHaveBeenCalled();
  });

  it('keeps Not Me rejection from re-proposing the same top hit', () => {
    mocks.artistSearch.results = [
      {
        id: 'artist-1',
        name: 'Test Artist',
        url: 'https://open.spotify.com/artist/artist-1',
        followers: 12_300,
        popularity: 48,
      },
    ];
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Test Artist' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Not Me' }));
    expect(screen.queryByText('Is This You?')).toBeNull();
    expect(
      screen.getByTestId('onboarding-artist-picker').getAttribute('data-mode')
    ).toBe('disambiguate');
    expect(screen.getByRole('button', { name: 'None of These' })).toBeDefined();
  });

  it('keeps the search field mounted while the artist name is typed', () => {
    mocks.artistSearch.query = '';
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: '' }}
        onSelectArtist={vi.fn()}
      />
    );
    // Prod 2026-11-01: the first keystroke swapped the field for the
    // proposal card, so every later keystroke was lost.
    mocks.artistSearch.isPending = true;
    const field = screen.getByPlaceholderText('Search Spotify artists');
    fireEvent.change(field, { target: { value: 'U' } });
    const after = screen.getByPlaceholderText('Search Spotify artists');
    fireEvent.change(after, { target: { value: 'Un' } });
    expect(
      screen.getByPlaceholderText('Search Spotify artists')
    ).toHaveProperty('value', 'Un');
  });
  it.each([false, true])(
    'prevents selecting previous-query results before and during replacement search (pending=%s)',
    pending => {
      mocks.artistSearch.results = [
        {
          id: 'old-result',
          name: 'Music 2 Win',
          url: 'https://open.spotify.com/artist/old-result',
          followers: 46_600,
          popularity: 48,
        },
      ];
      mocks.artistSearch.state = 'success';
      mocks.artistSearch.query = 'music';
      const onSelectArtist = vi.fn();
      fastRender(
        <OnboardingSpotifyArtistPickerCard
          state='output-available'
          output={{ action: 'open_artist_picker', query: 'music' }}
          onSelectArtist={onSelectArtist}
          onNoneOfThese={vi.fn()}
        />
      );
      const field = screen.getByRole('textbox', {
        name: 'Search Spotify artists',
      });
      mocks.artistSearch.isPending = pending;
      mocks.artistSearch.state = pending ? 'loading' : 'success';
      fireEvent.change(field, { target: { value: 'tim' } });
      expect(screen.queryByRole('button', { name: /Music 2 Win/ })).toBeNull();
      const staleChoice = screen.getByText('Music 2 Win').closest('button');
      expect(staleChoice).toBeDisabled();
      if (staleChoice) fireEvent.click(staleChoice);
      expect(onSelectArtist).not.toHaveBeenCalled();
      expect(
        screen.getByRole('textbox', { name: 'Search Spotify artists' })
      ).toBe(field);
      expect(field).toHaveValue('tim');
    }
  );

  it('lets the visitor continue without Spotify while search is still pending', () => {
    mocks.artistSearch.query = '';
    mocks.artistSearch.isPending = true;
    mocks.artistSearch.state = 'loading';
    const onNoneOfThese = vi.fn();
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: '' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search Spotify artists' }),
      { target: { value: 'Tim White' } }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledOnce();
  });

  it('offers the path without Spotify before the visitor enters an artist name', () => {
    mocks.artistSearch.query = '';
    const onNoneOfThese = vi.fn();
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: null }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledOnce();
    expect(mocks.artistSearch.search).not.toHaveBeenCalled();
  });

  it('lets the visitor clear a prefilled query without restoring it or exposing old results', () => {
    mocks.artistSearch.query = 'music';
    mocks.artistSearch.state = 'success';
    mocks.artistSearch.results = [
      {
        id: 'old-result',
        name: 'Music 2 Win',
        url: 'https://open.spotify.com/artist/old-result',
        popularity: 48,
      },
    ];
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'music' }}
        onSelectArtist={vi.fn()}
      />
    );
    const field = screen.getByRole('textbox', {
      name: 'Search Spotify artists',
    });
    fireEvent.change(field, { target: { value: '' } });
    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: /Music 2 Win/ })).toBeNull();
    expect(mocks.artistSearch.clear).toHaveBeenCalled();
  });

  it('hides category strangers and keeps only similar names (ONB-66 / JOV-16243)', () => {
    mocks.artistSearch.query = 'hip hop';
    mocks.artistSearch.results = [
      {
        id: 'hiphop',
        name: 'Hip Hop Acadia',
        url: 'https://open.spotify.com/artist/hiphop',
        followers: 2_000_000,
        popularity: 55,
      },
      {
        id: 'joined',
        name: 'Hiphop Acadia',
        url: 'https://open.spotify.com/artist/joined',
        followers: 3_000_000,
        popularity: 60,
      },
      {
        id: 'milo',
        name: 'Milo Fern',
        url: 'https://open.spotify.com/artist/milo',
        followers: 40_000_000,
        popularity: 90,
      },
      {
        id: 'rin',
        name: 'Rin Calder',
        url: 'https://open.spotify.com/artist/rin',
        followers: 90_000_000,
        popularity: 100,
      },
    ];
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'hip hop' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={vi.fn()}
      />
    );

    expect(screen.queryByText('Is This You?')).toBeNull();
    expect(
      screen.getByText(/Similar names only\. Check the photo before choosing/i)
    ).toBeDefined();
    expect(screen.getByText('Hip Hop Acadia')).toBeDefined();
    expect(screen.getByText(/^Similar · /)).toBeDefined();
    expect(screen.queryByText('Hiphop Acadia')).toBeNull();
    expect(screen.queryByText('Milo Fern')).toBeNull();
    expect(screen.queryByText('Rin Calder')).toBeNull();
    expect(screen.getByRole('button', { name: 'None of These' })).toBeDefined();
  });

  it('shows empty-honest copy when Spotify hits share no name with the query', () => {
    mocks.artistSearch.query = 'Daft Punk';
    mocks.artistSearch.results = [
      {
        id: 'bunny',
        name: 'Bad Bunny',
        url: 'https://open.spotify.com/artist/bunny',
        followers: 80_000_000,
        popularity: 100,
      },
    ];
    fastRender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Daft Punk' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={vi.fn()}
      />
    );

    expect(screen.queryByText('Bad Bunny')).toBeNull();
    expect(screen.getByText(/No exact match yet/i)).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    ).toBeDefined();
  });
});
