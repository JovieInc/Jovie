import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingSpotifyArtistPickerCard } from './OnboardingSpotifyArtistPickerCard';

const search = vi.hoisted(() => ({
  error: null as string | null,
  query: '',
  search: vi.fn(),
  searchImmediate: vi.fn(),
  clear: vi.fn(),
}));

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: [],
    state: search.error ? 'error' : 'idle',
    error: search.error,
    search: search.search,
    searchImmediate: search.searchImmediate,
    clear: search.clear,
    query: search.query,
    isPending: false,
  }),
}));

describe('OnboardingSpotifyArtistPickerCard', () => {
  beforeEach(() => {
    search.error = null;
    search.query = '';
    vi.clearAllMocks();
  });

  // ONB-66 / JOV-16243: colocated receipt; match honesty lives in unit tests.
  it('announces a pending search and keeps focus through the empty result', async () => {
    const user = userEvent.setup();
    const picker = (
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: null }}
        onSelectArtist={vi.fn()}
      />
    );
    const { container, rerender } = render(picker);
    const input = screen.getByRole('textbox', {
      name: 'Search Spotify artists',
    });
    const status = screen.getByRole('status');
    expect(input).toHaveAttribute('data-host-drawn');
    expect(status).toBeEmptyDOMElement();

    await user.type(input, 'Alex');
    expect(input).toHaveValue('Alex');
    expect(status).toHaveTextContent('Searching Spotify');
    expect(status.closest('[aria-busy="true"]')).toBeNull();

    search.query = 'Alex';
    rerender(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: null }}
        onSelectArtist={vi.fn()}
      />
    );
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Alex');
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toBeEmptyDOMElement();
    expect(screen.getByText(/No exact match yet/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('announces a failed search as an alert', () => {
    render(
      <OnboardingSpotifyArtistPickerCard
        state='output-error'
        onSelectArtist={vi.fn()}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Spotify search did not load'
    );
  });

  it('offers a way past the picker when Spotify search fails (JOV-16140)', async () => {
    search.error = 'Search temporarily unavailable';
    search.query = 'Night Owls';
    const onNoneOfThese = vi.fn();
    const user = userEvent.setup();
    render(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Night Owls' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Spotify search is having trouble'
    );
    await user.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledExactlyOnceWith(
      'Continue Without Spotify'
    );
  });

  it('lets someone without Spotify continue before searching', async () => {
    const onNoneOfThese = vi.fn();
    const user = userEvent.setup();
    render(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: null }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledExactlyOnceWith(
      'Continue Without Spotify'
    );
    expect(search.search).not.toHaveBeenCalled();
  });

  it('passes the visible skip label while resolving a prefilled search', async () => {
    const onNoneOfThese = vi.fn();
    const user = userEvent.setup();
    render(
      <OnboardingSpotifyArtistPickerCard
        state='output-available'
        output={{ action: 'open_artist_picker', query: 'Night Owls' }}
        onSelectArtist={vi.fn()}
        onNoneOfThese={onNoneOfThese}
      />
    );
    expect(screen.getByTestId('onboarding-artist-picker')).toHaveAttribute(
      'data-mode',
      'proposal'
    );
    await user.click(
      screen.getByRole('button', { name: 'Continue Without Spotify' })
    );
    expect(onNoneOfThese).toHaveBeenCalledExactlyOnceWith(
      'Continue Without Spotify'
    );
    expect(search.search).toHaveBeenCalledWith('Night Owls');
  });
});
