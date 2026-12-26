'use client';

import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { ProfilesWorkspaceData } from '@/app/app/(shell)/profiles/data';
import {
  connectionSuggestionsQueryKey,
  ProfilesWorkspace,
} from '@/app/app/(shell)/profiles/ProfilesWorkspace';
import { data } from '@/app/app/(shell)/profiles/profiles-workspace-fixtures';
import { AppShellRightRail } from '@/components/shell/AppShellRightRail';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';

type SurfaceRow = Extract<
  ProfilesWorkspaceData['rows'][number],
  { rowType: 'surface' }
>;

const BASE_ROW = data.rows.find(
  (row): row is SurfaceRow => row.rowType === 'surface'
);

function row(platform: string, overrides: Partial<SurfaceRow> = {}) {
  if (!BASE_ROW) throw new Error('Presence fixture needs a surface row');
  return {
    ...BASE_ROW,
    id: `fixture-${platform}`,
    platform,
    kind: 'dsp',
    label: 'Vale Orchard',
    handle: null,
    url: `https://example.invalid/${platform}/12345`,
    monitoringState: 'active',
    identityPhoto: undefined,
    ...overrides,
  } satisfies SurfaceRow;
}

/**
 * The twelve rows from the design partner's Presence screenshot (JOV-7140):
 * plan-locked rows, a nameless Genius row, a route-word NetEase handle and
 * platforms without an official glyph. Presentation only: no request.
 */
export const PRESENCE_CONNECTIONS_FIXTURE_DATA: ProfilesWorkspaceData = {
  ...data,
  artist: {
    name: 'Vale Orchard',
    username: 'vale-orchard-example',
    avatarUrl: null,
    isPublic: true,
  },
  rows: [
    row('beatport'),
    row('genius', {
      kind: 'authority',
      label: 'Genius',
      monitoringState: 'locked',
    }),
    row('amazon'),
    row('audius', { handle: 'vale-orchard-example' }),
    row('boomplay', { monitoringState: 'locked' }),
    row('gaana'),
    row('joox', { monitoringState: 'locked' }),
    row('flo', { monitoringState: 'locked' }),
    row('netease', {
      handle: '@artist',
      url: 'https://music.163.invalid/#/artist?id=12345',
    }),
    row('amazon_music', { monitoringState: 'locked' }),
    row('yandex'),
    row('qobuz', { monitoringState: 'locked' }),
  ],
};

const FIXTURE_SCOPE = {
  actorId: 'fixture-actor',
  workspaceId: 'fixture-workspace',
  target: 'creator',
} as const;

function FixturePanel() {
  const panel = useRightPanel();
  return panel ? <AppShellRightRail>{panel}</AppShellRightRail> : null;
}

export function PresenceProfilesRenderFixture() {
  // Seeded and never stale, so the capture makes no request (the real route
  // reads suggestions from an authenticated API the capture runs without).
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(
      connectionSuggestionsQueryKey(
        PRESENCE_CONNECTIONS_FIXTURE_DATA.profileId,
        FIXTURE_SCOPE
      ),
      []
    );
    return client;
  });
  return (
    <div
      data-testid='presence-connections-render-fixture'
      className='min-h-screen bg-base p-4 text-primary-token'
    >
      <QueryClientProvider client={queryClient}>
        <HeaderActionsProvider>
          <RightPanelProvider>
            <TooltipProvider>
              <div className='relative flex h-screen min-w-0 overflow-hidden'>
                <ProfilesWorkspace
                  scope={FIXTURE_SCOPE}
                  data={PRESENCE_CONNECTIONS_FIXTURE_DATA}
                />
                <FixturePanel />
              </div>
            </TooltipProvider>
          </RightPanelProvider>
        </HeaderActionsProvider>
      </QueryClientProvider>
    </div>
  );
}
