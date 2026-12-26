import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  ProfilesWorkspaceData,
  ProfileWorkspaceSurfaceRow,
} from '@/app/app/(shell)/profiles/data';
import {
  connectionSuggestionsQueryKey,
  ProfilesWorkspace,
} from '@/app/app/(shell)/profiles/ProfilesWorkspace';
import { AppShellRightRail } from '@/components/shell/AppShellRightRail';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import {
  MISSING_IDENTITY_PHOTO,
  type SourceIdentity,
} from '@/lib/profile-surfaces/presence-identity';
import { presenceWorkspaceScopeKey } from './workspace-controller';

const scope = {
  actorId: 'public-review-fixture',
  workspaceId: 'public-review-fixture',
  target: 'creator' as const,
};
const observedAt = '2026-10-08T01:00:00.000Z';
const sources = [
  {
    platform: 'soundcloud',
    kind: 'dsp',
    handle: '@valeorchard',
    url: 'https://example.invalid/soundcloud.com/vale-orchard',
    image: '/img/demo-artists/ivo-lindqvist/night-ferry.webp',
    status: 'available',
  },
  {
    platform: 'youtube',
    kind: 'social',
    handle: '@valeorchard',
    url: 'https://example.invalid/www.youtube.com/vale-orchard',
    image: '/img/demo-artists/ivo-lindqvist/night-ferry.webp',
    status: 'available',
  },
  {
    platform: 'deezer',
    kind: 'dsp',
    handle: null,
    url: 'https://example.invalid/www.deezer.com/vale-orchard',
    image: '/img/demo-artists/ivo-lindqvist/night-ferry.webp',
    status: 'available',
  },
  {
    platform: 'tidal',
    kind: 'dsp',
    handle: null,
    url: 'https://example.invalid/tidal.com/vale-orchard',
    image: null,
    status: 'available',
  },
  {
    platform: 'instagram',
    kind: 'social',
    handle: '@valeorchard',
    url: 'https://example.invalid/instagram.com/vale-orchard',
    image: null,
    status: 'unsupported',
  },
] as const;

const rows: ProfileWorkspaceSurfaceRow[] = sources.map(source => ({
  id: `public-review-${source.platform}`,
  rowType: 'surface',
  kind: source.kind,
  platform: source.platform,
  label: 'Vale Orchard',
  handle: source.handle,
  url: source.url,
  trackedUrl: null,
  // Simulated inventory state, not a statement of account ownership.
  qualificationStatus: 'qualified',
  isOfficial: false,
  monitoringState: 'unavailable',
  rank: null,
  previousRank: null,
  lastObservedAt: null,
  identityPhoto: source.image
    ? {
        url: source.image,
        source: 'public_metadata',
        kind: 'profile',
        verified: false,
        observedAt,
        freshness: 'current',
      }
    : MISSING_IDENTITY_PHOTO,
}));
const data: ProfilesWorkspaceData = {
  profileId: '', // No authenticated suggestion API calls in this public fixture.
  artist: {
    name: 'Vale Orchard',
    username: 'vale-orchard',
    avatarUrl: null,
    isPublic: true,
  },
  rows,
  monitoringLimit: 0,
  monitoredCount: 0,
  qualifiedShare: 0,
  bestJovieRank: null,
  lastObservedAt: null,
  providerAvailable: false,
};

// Reproduces the observed discovery gap, not a live account snapshot:
// 40 profiles, six awaiting identity decisions, no connection suggestions.
const pendingReviewData: ProfilesWorkspaceData = {
  ...data,
  rows: [
    ...Array.from(
      { length: 6 },
      (_, index): ProfileWorkspaceSurfaceRow => ({
        ...rows[0],
        id: `pending-review-${index}`,
        platform: index === 0 ? '7digital' : `pending_${index}`,
        label: index === 0 ? '7digital' : `Pending Profile ${index + 1}`,
        handle: null,
        url: `https://example.com/pending-profile-${index + 1}`,
        qualificationStatus: 'suggested',
        monitoringState: index === 0 ? 'locked' : 'active',
        identityPhoto: MISSING_IDENTITY_PHOTO,
        identityEvidence: {
          sourceCount: 1,
          sourceTypes: ['identity_link'],
          confidence: 0.7,
        },
      })
    ),
    ...rows,
    ...Array.from(
      { length: 29 },
      (_, index): ProfileWorkspaceSurfaceRow => ({
        ...rows[0],
        id: `qualified-review-${index}`,
        label: `Qualified Profile ${index + 1}`,
        platform: `qualified_${index}`,
        url: `https://example.com/qualified-profile-${index + 1}`,
        identityPhoto: MISSING_IDENTITY_PHOTO,
      })
    ),
  ],
};

function FixturePanel() {
  const panel = useRightPanel();
  return panel ? <AppShellRightRail>{panel}</AppShellRightRail> : null;
}
function PublicSourcesFixture({
  pinnedProfile = false,
  pendingIdentityReview = false,
  suggestionCount = 0,
}: Readonly<{
  pinnedProfile?: boolean;
  pendingIdentityReview?: boolean;
  suggestionCount?: number;
}>) {
  const baseData = pendingIdentityReview ? pendingReviewData : data;
  const fixtureData = pinnedProfile
    ? {
        ...baseData,
        rows: [
          ...baseData.rows,
          {
            ...rows[0],
            id: 'jovie-profile-review',
            kind: 'jovie' as const,
            platform: 'jovie',
            label: 'Jovie Profile',
            url: 'https://example.invalid/vale-orchard',
            qualificationStatus: 'qualified' as const,
          },
        ],
      }
    : baseData;
  const [client] = useState(() => {
    const cache = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    cache.setQueryData(
      connectionSuggestionsQueryKey(fixtureData.profileId, scope),
      Array.from({ length: suggestionCount }, (_, index) => ({
        id: `identity-fixture-${index}`,
        type: 'social_link',
        platform: 'youtube',
        platformLabel: 'YouTube',
        title: `@identity-fixture-${index}`,
        externalUrl: `https://www.youtube.com/@identity-fixture-${index}`,
        confidence: 0.9,
      }))
    );
    sources.forEach((source, index) => {
      const identity: SourceIdentity = {
        status: source.status,
        displayName: source.image ? 'Vale Orchard' : null,
        pageTitle: source.platform === 'tidal' ? 'Vale Orchard' : null,
        sourceUrl: source.url,
        photo:
          source.platform === 'tidal'
            ? {
                url: '/img/demo-artists/ivo-lindqvist/glass-coast.webp',
                source: 'public_metadata',
                kind: 'generic',
                verified: false,
                observedAt,
                freshness: 'current',
              }
            : (rows[index]?.identityPhoto ?? MISSING_IDENTITY_PHOTO),
      };
      cache.setQueryData(
        [
          'profile-source-identity',
          presenceWorkspaceScopeKey(scope),
          `public-review-${source.platform}`,
          source.url,
        ],
        identity
      );
    });
    return cache;
  });
  return (
    <QueryClientProvider client={client}>
      <HeaderActionsProvider>
        <RightPanelProvider>
          <section
            aria-label='Public source photo review fixture'
            className='space-y-3 p-3'
          >
            <div className='text-xs text-secondary-token'>
              <strong className='block text-primary-token'>
                Public source photo fixture · October 7, 2026
              </strong>
              Simulated portraits, artwork and missing photos. Select a service
              to compare its source.
            </div>
            <div className='relative flex h-160 min-w-0 overflow-hidden border border-subtle bg-surface-0'>
              <ProfilesWorkspace
                data={fixtureData}
                scope={scope}
                editableArtist={
                  pinnedProfile
                    ? {
                        id: fixtureData.profileId,
                        owner_user_id: scope.actorId,
                        handle: fixtureData.artist.username,
                        name: fixtureData.artist.name,
                        tagline: 'Artist and producer.',
                        spotify_id: '',
                        published: true,
                        is_verified: false,
                        is_featured: false,
                        marketing_opt_out: false,
                        created_at: observedAt,
                      }
                    : undefined
                }
              />
              <FixturePanel />
            </div>
          </section>
        </RightPanelProvider>
      </HeaderActionsProvider>
    </QueryClientProvider>
  );
}
const meta = {
  title: 'Presence/ProfilesPublicSources',
  component: PublicSourcesFixture,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true, navigation: { pathname: '/app/presence' } },
  },
} satisfies Meta<typeof PublicSourcesFixture>;
export default meta;
type Story = StoryObj<typeof meta>;
export const PublicPortraitsAndExceptions: Story = {};
export const PinnedProfileAndActions: Story = { args: { pinnedProfile: true } };
export const PendingIdentitiesWithoutSuggestions: Story = {
  args: { pendingIdentityReview: true },
};
export const CombinedIdentityActionsAndReview: Story = {
  args: { pinnedProfile: true, pendingIdentityReview: true },
};
export const ManySuggestedProfiles: Story = {
  args: {
    pinnedProfile: true,
    pendingIdentityReview: true,
    suggestionCount: 24,
  },
};
