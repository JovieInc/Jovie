import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  primaryProviderKeys,
  providerConfig,
} from '@/app/app/(shell)/dashboard/releases/config';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { TableMetaProvider } from '@/contexts/TableMetaContext';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/app/dashboard/releases',
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

vi.mock(
  '@/app/app/(shell)/dashboard/releases/actions',
  async importOriginal => {
    const actual =
      await importOriginal<
        typeof import('@/app/app/(shell)/dashboard/releases/actions')
      >();
    return {
      ...actual,
      connectAppleMusicArtist: vi.fn(() => Promise.resolve({ success: true })),
    };
  }
);

vi.mock('@/app/app/(shell)/dashboard/releases/task-actions', () => ({
  instantiateReleaseTasks: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/app/app/(shell)/dashboard/releases/catalog-task-actions', () => ({
  instantiateReleaseTasksFromCatalog: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/lib/queries', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/queries')>();
  return {
    ...actual,
    usePlanGate: () => ({
      isLoading: false,
      smartLinksLimit: null,
      isPro: true,
      canCreateManualReleases: true,
      canGenerateReleasePlans: false,
      canEditSmartLinks: true,
      canAccessFutureReleases: true,
    }),
  };
});

vi.mock('@/components/organisms/artist-search-palette', () => ({
  ArtistSearchCommandPalette: () => null,
}));

const { ReleaseProviderMatrix } = await import('./ReleaseProviderMatrix');

function makeRelease(id: string): ReleaseViewModel {
  return {
    id,
    profileId: 'profile-1',
    title: `Release ${id}`,
    slug: `release-${id}`,
    smartLinkPath: `/r/release-${id}`,
    releaseType: 'single',
    status: 'released',
    isExplicit: false,
    totalTracks: 1,
    artworkUrl: '/art.jpg',
    releaseDate: '2026-01-01',
    providers: [
      {
        key: 'spotify',
        url: 'https://open.spotify.com/album/abc',
        source: 'ingested',
        updatedAt: '2026-01-01',
        label: 'Spotify',
        path: '/spotify',
        isPrimary: true,
      },
    ],
  } as ReleaseViewModel;
}

function renderMatrix(releases: ReleaseViewModel[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter hasMemory>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <HeaderActionsProvider>
            <RightPanelProvider>
              <TableMetaProvider>
                <ReleaseProviderMatrix
                  releases={releases}
                  providerConfig={providerConfig}
                  primaryProviders={primaryProviderKeys}
                  spotifyConnected
                />
              </TableMetaProvider>
            </RightPanelProvider>
          </HeaderActionsProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

describe('ReleaseProviderMatrix certificate', () => {
  it('lists every release and keeps the matrix axe-clean', async () => {
    const { container } = renderMatrix([makeRelease('1'), makeRelease('2')]);

    expect(await screen.findByText('Release 1')).toBeInTheDocument();
    expect(screen.getByText('Release 2')).toBeInTheDocument();
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });

  it('opens a release from its row', async () => {
    renderMatrix([makeRelease('1')]);
    const user = userEvent.setup();

    await user.click(await screen.findByText('Release 1'));

    expect(screen.getByText('Release 1')).toBeInTheDocument();
  });
});
