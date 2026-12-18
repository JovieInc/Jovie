'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { useArtistSearchQuery } from '@/lib/queries';
import type {
  ComboboxOption,
  PendingClaim,
  SearchResult,
  SelectionState,
  UseArtistSelectionFormReturn,
} from './types';

export function useArtistSelectionForm(): UseArtistSelectionFormReturn {
  const router = useRouter();
  const [selectedArtist, setSelectedArtist] = useState<SearchResult | null>(
    null
  );
  const [pendingClaim, setPendingClaim] = useState<PendingClaim | null>(null);
  const canAutoSelectClaim = useRef(true);
  const [state, setState] = useState<SelectionState>({
    loading: false,
    error: null,
    retryCount: 0,
  });

  const {
    results: searchResults,
    state: searchState,
    error: searchError,
    isPending: isSearchPending,
    search: searchArtists,
    clear: clearResults,
  } = useArtistSearchQuery();

  const isLoading = isSearchPending || searchState === 'loading';
  const canSelectResult = !isLoading && searchState === 'success';

  // Check for pending claim in sessionStorage
  useEffect(() => {
    const stored = sessionStorage.getItem('pendingClaim');
    if (stored) {
      try {
        const claim = JSON.parse(stored) as PendingClaim;
        setPendingClaim(claim);

        // Auto-populate the search with the pending artist name
        searchArtists(claim.artistName);
      } catch {
        setState(prev => ({ ...prev, error: 'Invalid pending claim data' }));
      }
    }
  }, [searchArtists]);

  const handleArtistSelect = useCallback(
    (option: ComboboxOption | null) => {
      if (option === null) {
        canAutoSelectClaim.current = false;
        setSelectedArtist(null);
        return;
      }

      if (!canSelectResult) return;

      const artist = searchResults.find(result => result.id === option.id);
      if (artist) {
        canAutoSelectClaim.current = false;
        setSelectedArtist(artist);
      }
    },
    [canSelectResult, searchResults]
  );

  const handleInputChange = useCallback(
    (value: string) => {
      canAutoSelectClaim.current = false;
      if (value.trim()) {
        searchArtists(value);
      } else {
        clearResults();
      }
    },
    [searchArtists, clearResults]
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedArtist) return;

      setState(prev => ({ ...prev, loading: true, error: null }));

      try {
        // Store the selected artist for the onboarding process
        sessionStorage.setItem(
          'selectedArtist',
          JSON.stringify({
            spotifyId: selectedArtist.id,
            artistName: selectedArtist.name,
            imageUrl: selectedArtist.imageUrl,
            timestamp: Date.now(),
          })
        );

        // Clear the pending claim
        sessionStorage.removeItem('pendingClaim');

        // Redirect to onboarding
        router.push(APP_ROUTES.START);
      } catch {
        setState(prev => ({
          ...prev,
          error: 'Failed to save artist selection. Please try again.',
          loading: false,
        }));
      }
    },
    [selectedArtist, router]
  );

  const handleSkip = useCallback(() => {
    // Clear any pending claims and redirect to onboarding
    sessionStorage.removeItem('pendingClaim');
    sessionStorage.removeItem('selectedArtist');
    router.push(APP_ROUTES.START);
  }, [router]);

  const retryOperation = useCallback(() => {
    setState(prev => ({
      ...prev,
      error: null,
      retryCount: prev.retryCount + 1,
    }));
  }, []);

  const options = useMemo(
    () =>
      canSelectResult
        ? searchResults.map(artist => ({
            id: artist.id,
            name: artist.name,
            imageUrl: artist.imageUrl,
          }))
        : [],
    [canSelectResult, searchResults]
  );

  // The pending claim can preselect once, while the search is still untouched.
  useEffect(() => {
    if (!pendingClaim || !canAutoSelectClaim.current || !canSelectResult) {
      return;
    }

    const matchingArtist = searchResults.find(
      artist =>
        artist.name.toLowerCase() === pendingClaim.artistName.toLowerCase() ||
        artist.id === pendingClaim.spotifyId
    );
    if (matchingArtist) {
      canAutoSelectClaim.current = false;
      setSelectedArtist(matchingArtist);
    }
  }, [canSelectResult, pendingClaim, searchResults]);

  return {
    selectedArtist,
    pendingClaim,
    state,
    searchError,
    isLoading,
    options,
    handleArtistSelect,
    handleInputChange,
    handleSubmit,
    handleSkip,
    retryOperation,
  };
}
