import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/queries/keys';
import { OnboardingSpotifyArtistPickerCard } from './OnboardingSpotifyArtistPickerCard';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: 0 } },
});
const pausedCopy = 'Waiting for connection. Search resumes automatically.';
const onSelectArtist = vi.fn();
const onNoneOfThese = vi.fn();

function renderPicker(query: string | null = null) {
  return render(
    <QueryClientProvider client={queryClient}>
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query }}
        onSelectArtist={onSelectArtist}
        onNoneOfThese={onNoneOfThese}
      />
    </QueryClientProvider>
  );
}

describe('paused onboarding artist search', () => {
  beforeEach(() => {
    queryClient.clear();
    onlineManager.setOnline(true);
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = new URL(url, 'https://jov.ie').searchParams.get('q')!;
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

  it('never offers an earlier artist while offline and selects only the latest result after reconnecting', async () => {
    renderPicker();
    const field = screen.getByRole('textbox', {
      name: 'Search Spotify artists',
    });
    fireEvent.change(field, { target: { value: 'Alpha' } });
    await screen.findByRole('button', { name: /Alpha.*Use/ });
    act(() => onlineManager.setOnline(false));
    fireEvent.change(field, { target: { value: 'Beta' } });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(pausedCopy)
    );
    expect(screen.queryByRole('button', { name: /Alpha.*Use/ })).toBeNull();
    expect(screen.queryByText(/No exact match yet/)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledOnce();
    expect(onSelectArtist).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: 'Gamma' } });
    await waitFor(() =>
      expect(
        queryClient.getQueryState(queryKeys.spotify.artistSearch('Gamma', 5))
          ?.fetchStatus
      ).toBe('paused')
    );
    act(() => onlineManager.setOnline(true));
    const latest = await screen.findByRole('button', { name: /Gamma.*Use/ });
    expect(screen.queryByRole('button', { name: /Alpha.*Use/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Beta.*Use/ })).toBeNull();
    fireEvent.click(latest);
    expect(onSelectArtist).toHaveBeenCalledOnce();
    expect(onSelectArtist).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'gamma', name: 'Gamma' })
    );
  });

  it('keeps an offline prefilled proposal unconfirmed with an explicit waiting state and manual fallback', async () => {
    onlineManager.setOnline(false);
    renderPicker('Offline Artist');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(pausedCopy)
    );
    expect(screen.getByRole('button', { name: "That's Me" })).toBeDisabled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledOnce();
    expect(onSelectArtist).not.toHaveBeenCalled();
    expect(screen.queryByText(/No exact match yet/)).toBeNull();
  });
});
