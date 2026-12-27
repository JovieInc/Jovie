import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibrarySurface } from '@/app/app/(shell)/library/LibrarySurface';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { buildAsset } from './library-surface-fixtures';

Element.prototype.scrollIntoView = vi.fn();

const founderDoor = vi.hoisted(() => ({
  chatMode: undefined as 'ov' | undefined,
}));
vi.mock('@/contexts/FounderDoorContext', () => ({
  useFounderDoor: () => founderDoor,
}));

const navigationMock = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: navigationMock.push,
    replace: navigationMock.replace,
    refresh: navigationMock.refresh,
  }),
  useSearchParams: () => navigationMock.searchParams,
}));

vi.mock('next/image', () => ({
  default: (
    props: ComponentProps<'img'> & { readonly unoptimized?: boolean }
  ) => {
    const { unoptimized: _unoptimized, ...imgProps } = props;
    return <img alt='' {...imgProps} />;
  },
}));

vi.mock('@/app/app/(shell)/dashboard/releases/actions', () => ({
  archiveLibraryRelease: vi.fn().mockResolvedValue({ success: true }),
  restoreRelease: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/app/app/(shell)/library/actions', () => ({
  archiveLibraryMerchCard: vi.fn().mockResolvedValue({ success: true }),
  restoreLibraryMerchCard: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/queries/useReleaseMutations', () => ({
  useSyncReleasesFromSpotifyMutation: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
}));

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: () => ({
    playbackState: {
      activeTrackId: null,
      isPlaying: false,
      playbackStatus: 'idle',
      lastErrorReason: null,
      currentTime: 0,
      duration: 0,
      trackTitle: null,
      releaseTitle: null,
      artistName: null,
      artworkUrl: null,
      hasLyrics: false,
    },
    toggleTrack: vi.fn().mockResolvedValue(undefined),
    seek: vi.fn(),
    stop: vi.fn(),
    onError: vi.fn(() => () => undefined),
  }),
}));

function RightPanelOutlet() {
  return useRightPanel();
}

function renderLibrary(
  assets: readonly ReturnType<typeof buildAsset>[],
  canSyncSpotify = false
) {
  return render(
    <NuqsAdapter>
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <RightPanelProvider>
            <LibrarySurface assets={assets} canSyncSpotify={canSyncSpotify} />
            <RightPanelOutlet />
          </RightPanelProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </NuqsAdapter>
  );
}

describe('LibrarySurface toolbar: search, filters and the Add menu', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    navigationMock.push.mockClear();
  });

  it('keeps the YouTube ledger reachable from every Work state', async () => {
    const user = userEvent.setup();
    const emptyLibrary = renderLibrary([]);

    expect(
      screen.queryByRole('link', { name: /YouTube/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Releases' })).toBeVisible();

    emptyLibrary.unmount();
    const noImports = renderLibrary([buildAsset()]);
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    noImports.unmount();
    renderLibrary([buildAsset()], true);

    expect(
      screen.queryByRole('link', { name: /YouTube/ })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.queryByRole('menuitem', { name: /YouTube/ })).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: 'Sync from Spotify' })
    ).toBeVisible();
    expect(navigationMock.push).not.toHaveBeenCalled();
  });

  it('narrows Work rows with the toolbar search', async () => {
    const user = userEvent.setup();
    renderLibrary([
      buildAsset(),
      buildAsset({ id: 'release-2', title: 'Daisychain', upc: null }),
    ]);

    await user.type(
      screen.getByRole('searchbox', { name: 'Search Work' }),
      'daisy'
    );

    await waitFor(() => {
      expect(screen.queryByText('Take Me Over')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('Daisychain').length).toBeGreaterThan(0);
    expect(new URL(window.location.href).searchParams.get('q')).toBe('daisy');
  });

  it('says what the search missed and resets it', async () => {
    const user = userEvent.setup();
    renderLibrary([buildAsset()]);

    await user.type(
      screen.getByRole('searchbox', { name: 'Search Work' }),
      'nothing here'
    );

    expect(
      await screen.findByText('Nothing in this view matches "nothing here".')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset View' }));
    await waitFor(() => {
      expect(screen.getAllByText('Take Me Over').length).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(new URL(window.location.href).searchParams.get('q')).toBeNull();
    });
    expect(screen.getByRole('searchbox', { name: 'Search Work' })).toHaveValue(
      ''
    );
  });

  it('shows a quick filter as a chip and removes it', async () => {
    const user = userEvent.setup();
    renderLibrary([
      buildAsset(),
      buildAsset({ id: 'release-2', title: 'Daisychain', status: 'draft' }),
    ]);

    const suggestions = screen.getByTestId('library-filter-suggestions');
    const statusSuggestion = Array.from(
      suggestions.querySelectorAll('button')
    ).find(button => button.textContent?.startsWith('Status'));
    expect(statusSuggestion).toBeDefined();
    await user.click(statusSuggestion as HTMLButtonElement);

    const chips = screen.getByRole('list', { name: 'Applied Filters' });
    expect(chips).toHaveTextContent('Status');
    expect(
      screen.getByRole('button', { name: /show filters \(1\)/i })
    ).toBeInTheDocument();

    await user.click(within(chips).getByRole('button', { name: /remove/i }));
    expect(
      screen.queryByRole('list', { name: 'Applied Filters' })
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Daisychain').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Take Me Over').length).toBeGreaterThan(0);
  });
});
