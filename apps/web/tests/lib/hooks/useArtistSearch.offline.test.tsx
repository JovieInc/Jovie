import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: 0 } },
});
const requested: string[] = [];

function TestWrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('artist search while offline', () => {
  beforeEach(() => {
    queryClient.clear();
    requested.length = 0;
    onlineManager.setOnline(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = new URL(url, 'https://jov.ie').searchParams.get('q')!;
        requested.push(name);
        return Response.json([
          { id: name.toLowerCase(), name, popularity: 40, followers: 12_300 },
        ]);
      })
    );
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it('withholds previous artists during paused queries and resumes only the latest query', async () => {
    const { result } = renderHook(() => useArtistSearchQuery(), {
      wrapper: TestWrapper,
    });
    act(() => result.current.searchImmediate('Alpha'));
    await waitFor(() => expect(result.current.state).toBe('success'));
    expect(result.current.results.map(artist => artist.id)).toEqual(['alpha']);

    act(() => {
      onlineManager.setOnline(false);
      result.current.searchImmediate('Beta');
    });
    await waitFor(() => expect(result.current.results).toEqual([]));
    expect(result.current.state).toBe('loading');
    expect(result.current.isPaused).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.query).toBe('Beta');

    act(() => result.current.searchImmediate('Gamma'));
    expect(result.current.query).toBe('Gamma');
    expect(result.current.results).toEqual([]);
    expect(result.current.isPaused).toBe(true);
    expect(requested).toEqual(['Alpha']);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.state).toBe('success'));
    expect(result.current.query).toBe('Gamma');
    expect(result.current.isPaused).toBe(false);
    expect(result.current.results.map(artist => artist.id)).toEqual(['gamma']);
    expect(requested).toEqual(['Alpha', 'Gamma']);
  });
});
