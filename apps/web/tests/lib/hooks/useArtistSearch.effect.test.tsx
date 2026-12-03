import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';

afterEach(() => vi.unstubAllGlobals());

it('settles a search started by an effect without re-arming it on renders', async () => {
  const mockFetch = vi.fn().mockResolvedValue({
    ok: true,
    json: () =>
      Promise.resolve([
        {
          id: 'tim-white',
          name: 'Tim White',
          url: 'https://open.spotify.com/artist/tim-white',
          popularity: 42,
        },
      ]),
  });
  vi.stubGlobal('fetch', mockFetch);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const { result, rerender } = renderHook(
    () => {
      const artistSearch = useArtistSearchQuery({ debounceMs: 10 });
      const { search } = artistSearch;
      useEffect(() => {
        search('Tim White');
      }, [search]);
      return artistSearch;
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    }
  );

  await waitFor(() => {
    expect(result.current.state).toBe('success');
    expect(result.current.isPending).toBe(false);
  });
  rerender();
  expect(result.current.state).toBe('success');
  expect(result.current.isPending).toBe(false);
  expect(mockFetch).toHaveBeenCalledOnce();
});
