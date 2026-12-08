import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseArtistSearchQueryReturn } from '@/lib/queries';
import { useArtistSelectionForm } from './useArtistSelectionForm';

const query = vi.hoisted(() => ({
  current: {} as UseArtistSearchQueryReturn,
}));

vi.mock('@/lib/queries', () => ({
  useArtistSearchQuery: () => query.current,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const artist = {
  id: 'original',
  name: 'Sasha Waves',
  url: 'https://open.spotify.com/artist/original',
  popularity: 42,
};

describe('pending artist claim selection', () => {
  beforeEach(() => {
    sessionStorage.setItem(
      'pendingClaim',
      JSON.stringify({
        spotifyId: artist.id,
        artistName: artist.name,
        timestamp: 0,
      })
    );
    query.current = {
      state: 'loading',
      results: [artist],
      error: null,
      search: vi.fn(),
      searchImmediate: vi.fn(),
      clear: vi.fn(),
      query: artist.name,
      isPending: true,
    };
  });

  afterEach(() => sessionStorage.removeItem('pendingClaim'));

  it('waits for settled results and respects removal of the suggested artist', () => {
    const { result, rerender } = renderHook(useArtistSelectionForm);
    expect(result.current.selectedArtist).toBeNull();
    expect(result.current.options).toEqual([]);
    act(() => result.current.handleArtistSelect(artist));
    expect(result.current.selectedArtist).toBeNull();

    query.current = { ...query.current, state: 'success', isPending: false };
    rerender();
    expect(result.current.selectedArtist).toEqual(artist);

    act(() => result.current.handleArtistSelect(null));
    expect(result.current.selectedArtist).toBeNull();
  });

  it('lets the user choose from replacement results without auto-selecting the claim', () => {
    query.current = { ...query.current, results: [] };
    const { result, rerender } = renderHook(useArtistSelectionForm);
    act(() => result.current.handleInputChange('Waves'));

    query.current = {
      ...query.current,
      results: [artist],
      query: 'Waves',
      state: 'success',
      isPending: false,
    };
    rerender();
    expect(result.current.selectedArtist).toBeNull();

    act(() => result.current.handleArtistSelect(artist));
    expect(result.current.selectedArtist).toEqual(artist);
  });
});
