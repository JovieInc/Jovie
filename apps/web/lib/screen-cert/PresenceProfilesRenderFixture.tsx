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

const portrait = '/img/demo-artists/ivo-lindqvist/night-ferry.webp';
const checked = '2026-12-23T09:00:00Z';
const identityPhoto: SurfaceRow['identityPhoto'] = {
  url: portrait,
  kind: 'profile',
  source: 'public_metadata',
  verified: true,
  observedAt: checked,
  freshness: 'current',
};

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
    lastObservedAt: checked,
    ...overrides,
  } satisfies SurfaceRow;
}

/**
 * Synthetic services including the regression cases from JOV-7140:
 * plan-locked rows, a nameless Genius row, a route-word NetEase handle and
 * platforms without an official glyph. Presentation only: no request.
 */
export const PRESENCE_CONNECTIONS_FIXTURE_DATA: ProfilesWorkspaceData = {
  ...data,
  artist: {
    name: 'Vale Orchard',
    username: 'vale-orchard-example',
    avatarUrl: portrait,
    isPublic: true,
  },
  bestJovieRank: 2,
  lastObservedAt: checked,
  rows: [
    row('jovie', { kind: 'jovie' }),
    row('spotify', { identityPhoto, observedDisplayName: 'Vale Orchard' }),
    row('genius', {
      kind: 'authority',
      label: 'Genius',
      monitoringState: 'locked',
    }),
    row('apple_music', { identityPhoto, observedDisplayName: 'Vale Orchard' }),
    row('youtube', {
      kind: 'social',
      handle: 'valeorchard',
      identityPhoto,
      observedDisplayName: 'Vale Orchard',
    }),
    row('instagram', { kind: 'social', handle: 'valeorchard', identityPhoto }),
    row('tiktok', { kind: 'social', handle: 'orchard.sounds' }),
    row('soundcloud', { handle: 'valeorchard', identityPhoto }),
    row('tidal'),
    row('netease', {
      handle: '@artist',
      url: 'https://music.163.invalid/#/artist?id=12345',
    }),
    row('amazon_music', { monitoringState: 'locked' }),
    row('deezer'),
    row('website', { kind: 'website' }),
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
      className='min-h-screen bg-base text-primary-token'
    >
      <QueryClientProvider client={queryClient}>
        <HeaderActionsProvider>
          <RightPanelProvider>
            <TooltipProvider>
              <div className='relative flex h-dvh min-w-0 overflow-hidden'>
                <ProfilesWorkspace
                  editableArtist={{
                    id: PRESENCE_CONNECTIONS_FIXTURE_DATA.profileId,
                    owner_user_id: 'fixture-actor',
                    name: 'Vale Orchard',
                    handle: 'vale-orchard-example',
                    spotify_id: '',
                    tagline: 'Songs for the last train home.',
                    location: 'Portland, OR',
                    hometown: 'Eugene, OR',
                    genres: ['Indie pop', 'Folk'],
                    is_verified: true,
                    published: true,
                    is_featured: false,
                    marketing_opt_out: false,
                    created_at: checked,
                  }}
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
