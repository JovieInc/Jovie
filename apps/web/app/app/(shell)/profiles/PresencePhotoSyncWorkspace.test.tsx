import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { resetPresencePhotoSyncLedgerForTests } from '@/lib/profile-surfaces/presence-photo-sync';
import {
  applyCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';
import type { ProfilesWorkspaceData, ProfileWorkspaceSurfaceRow } from './data';
import { ProfilesWorkspace } from './ProfilesWorkspace';
import { catalogEvidence } from './profiles-workspace-fixtures';

vi.mock('@/contexts/FounderDoorContext', () => ({
  useFounderDoor: () => ({ chatMode: undefined, toggle: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

const youtube: ProfileWorkspaceSurfaceRow = {
  id: 'youtube',
  rowType: 'surface',
  kind: 'social',
  platform: 'youtube',
  label: 'YouTube',
  handle: '@unmarkedpavement',
  url: 'https://youtube.com/@unmarkedpavement',
  trackedUrl: null,
  qualificationStatus: 'qualified',
  isOfficial: true,
  monitoringState: 'active',
  rank: null,
  previousRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  identityPhoto: {
    url: 'https://cdn.example.com/platform.jpg',
    source: 'public_metadata',
    kind: 'profile',
    observedAt: '2026-07-01T00:00:00.000Z',
    freshness: 'current',
    verified: false,
  },
};

const suggested: ProfileWorkspaceSurfaceRow = {
  ...youtube,
  id: 'suggested-yt',
  label: 'Suggested YouTube',
  handle: '@maybe-me',
  url: 'https://youtube.com/@maybe-me',
  qualificationStatus: 'suggested',
  identityEvidence: catalogEvidence,
  isOfficial: false,
};

const data: ProfilesWorkspaceData = {
  profileId: '11111111-1111-4111-8111-111111111111',
  artist: {
    name: 'Unmarked Pavement',
    username: 'unmarkedpavement',
    avatarUrl: 'https://cdn.jov.ie/tim.jpg',
    isPublic: true,
  },
  rows: [youtube, suggested],
  monitoringLimit: 5,
  monitoredCount: 1,
  qualifiedShare: 0.5,
  bestJovieRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  providerAvailable: true,
};

function renderWorkspace(value = data) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <HeaderActionsProvider>
        <TooltipProvider>
          <ProfilesWorkspace
            data={value}
            removalPrincipal={{
              appActorId: 'user-one',
              authUserId: 'user-one',
              sessionId: 'session-one',
              impersonationSubject: null,
            }}
            scope={{
              actorId: 'user-one',
              workspaceId: value.profileId,
              target: 'creator',
            }}
          />
        </TooltipProvider>
      </HeaderActionsProvider>
    </QueryClientProvider>
  );
}

async function renderRegisteredRail() {
  let panel: ReactElement | null | undefined;
  await waitFor(() => {
    panel = vi.mocked(useRegisterRightPanel).mock.calls.at(-1)?.[0] as
      | ReactElement
      | null
      | undefined;
    expect(panel).not.toBeNull();
    expect(panel).not.toBeUndefined();
  });
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>{panel as ReactElement}</TooltipProvider>
    </QueryClientProvider>
  );
  await waitFor(() => {
    expect(
      within(view.container).getByTestId('presence-photo-sync-rail')
    ).toBeInTheDocument();
  });
  return view;
}

describe('Presence photo sync short path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCacheIsolationForTests();
    resetPresencePhotoSyncLedgerForTests();
    applyCacheScope({
      userId: 'user-one',
      sessionId: 'session-one',
      profileId: data.profileId,
      ready: true,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.includes('/api/suggestions')) {
        return Response.json({ success: true, suggestions: [] });
      }
      if (url.includes('/source')) {
        return Response.json({
          status: 'available',
          displayName: 'YouTube',
          pageTitle: null,
          sourceUrl: youtube.url,
          photo: youtube.identityPhoto,
        });
      }
      return Response.json({ success: true });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPresencePhotoSyncLedgerForTests();
  });

  it('opens Fix photo rail ready to Apply from a confirmed row action', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    fireEvent.contextMenu(
      screen.getByRole('row', { name: /@unmarkedpavement/ })
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Fix Photo' })
    );
    await renderRegisteredRail();
    expect(screen.getByTestId('presence-photo-sync-rail')).toBeInTheDocument();
    expect(screen.getByTestId('presence-photo-sync-apply')).toBeEnabled();
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-write-capability',
      'unsupported'
    );
  });

  it('keeps suggested rows out of Fix photo', async () => {
    renderWorkspace();
    fireEvent.contextMenu(screen.getByRole('row', { name: /@maybe-me/ }));
    expect(
      screen.queryByRole('menuitem', { name: 'Fix Photo' })
    ).not.toBeInTheDocument();
  });
});
