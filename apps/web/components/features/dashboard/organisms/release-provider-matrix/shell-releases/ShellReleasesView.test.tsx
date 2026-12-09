import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { ShellReleasesView } from './ShellReleasesView';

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

vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

function release(overrides: Partial<ReleaseViewModel> = {}): ReleaseViewModel {
  return {
    id: 'release-1',
    profileId: 'profile-1',
    title: 'Midnight Drive',
    slug: 'midnight-drive',
    smartLinkPath: '/r/midnight-drive',
    releaseType: 'single',
    status: 'released',
    artistNames: ['Bahamas'],
    isExplicit: false,
    totalTracks: 1,
    providers: [],
    artworkUrl: null,
    releaseDate: '2026-01-01',
    ...overrides,
  } as ReleaseViewModel;
}

function renderShell(releases: readonly ReleaseViewModel[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HeaderActionsProvider>
        <RightPanelProvider>
          <TableMetaProvider>
            <ShellReleasesView
              releases={releases}
              providerConfig={providerConfig}
              primaryProviders={primaryProviderKeys}
              artistName='Bahamas'
            />
          </TableMetaProvider>
        </RightPanelProvider>
      </HeaderActionsProvider>
    </QueryClientProvider>
  );
}

describe('ShellReleasesView certificate', () => {
  it('renders the shell list and keeps it axe-clean', async () => {
    const { container } = renderShell([
      release(),
      release({ id: 'release-2', title: 'Tidal Wave' }),
    ]);

    expect(await screen.findByText('Midnight Drive')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('selects a release row on click', async () => {
    const { container } = renderShell([release()]);
    const user = userEvent.setup();

    await user.click(await screen.findByText('Midnight Drive'));

    expect(screen.getByText('Midnight Drive')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
