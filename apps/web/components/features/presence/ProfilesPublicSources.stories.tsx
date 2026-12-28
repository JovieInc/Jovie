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
    handle: '@itstimwhite',
    url: 'https://soundcloud.com/itstimwhite',
    image: new URL(
      '../../../assets/profile-source-review/soundcloud.jpg',
      import.meta.url
    ).href,
    status: 'available',
  },
  {
    platform: 'youtube',
    kind: 'social',
    handle: '@timwhite',
    url: 'https://www.youtube.com/@timwhite',
    image: new URL(
      '../../../assets/profile-source-review/youtube.jpg',
      import.meta.url
    ).href,
    status: 'available',
  },
  {
    platform: 'deezer',
    kind: 'dsp',
    handle: null,
    url: 'https://www.deezer.com/artist/1672092',
    image: new URL(
      '../../../assets/profile-source-review/deezer.jpg',
      import.meta.url
    ).href,
    status: 'available',
  },
  {
    platform: 'tidal',
    kind: 'dsp',
    handle: null,
    url: 'https://tidal.com/artist/4978855',
    image: null,
    status: 'available',
  },
  {
    platform: 'instagram',
    kind: 'social',
    handle: '@timwhite',
    url: 'https://instagram.com/timwhite',
    image: null,
    status: 'unsupported',
  },
] as const;

const rows: ProfileWorkspaceSurfaceRow[] = sources.map(source => ({
  id: `public-review-${source.platform}`,
  rowType: 'surface',
  kind: source.kind,
  platform: source.platform,
  label: 'Tim White',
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
    name: 'Tim White',
    username: 'tim',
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
          reason: 'Your catalog lists this page.',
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
  profileId = data.profileId,
  suggestions = Array.from({ length: suggestionCount }, (_, index) => ({
    id: `identity-fixture-${index}`,
    type: 'social_link',
    platform: 'youtube',
    platformLabel: 'YouTube',
    title: `@identity-fixture-${index}`,
    externalUrl: `https://www.youtube.com/@identity-fixture-${index}`,
    confidence: 0.9,
  })),
}: Readonly<{
  pinnedProfile?: boolean;
  pendingIdentityReview?: boolean;
  suggestionCount?: number;
  profileId?: string;
  suggestions?: readonly Record<string, unknown>[];
}>) {
  const baseData = {
    ...(pendingIdentityReview ? pendingReviewData : data),
    profileId,
  };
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
            url: 'https://jov.ie/tim',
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
      suggestions
    );
    sources.forEach((source, index) => {
      const identity: SourceIdentity = {
        status: source.status,
        displayName: source.image ? 'Tim White' : null,
        pageTitle: source.platform === 'tidal' ? 'Tim White' : null,
        sourceUrl: source.url,
        photo:
          source.platform === 'tidal'
            ? {
                url: 'https://resources.tidal.com/images/0d033893/1532/4f1f/ba5d/9b9ec1f26cc2/750x750.jpg',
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
              Browser-observed SoundCloud, YouTube and Deezer portraits. Tidal
              is artwork; Instagram automatic inspection is unsupported. Review
              and monitoring states are simulated; this is not account ownership
              or production proof. Select a row to compare its source. Hover or
              keyboard-focus a row to inspect avatar emphasis.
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

/** Names an artist has to read in full before answering Add or Not me. */
export const SuggestedNamesInFull: Story = {
  args: {
    // Storybook answers the decision request with a 503, so Add and Not me fail.
    profileId: 'full-name-fixture',
    suggestions: [
      ['apple_music', 'Apple Music', 'Ivo Lindqvist'],
      [
        'youtube_music',
        'YouTube Music',
        'The Extremely Long Collaborative Ensemble Featuring Endless Guest Artists',
      ],
      [
        'soundcloud',
        'SoundCloud',
        '@ivolindqvistandtheunreasonablylonghandlewithoutanyspaces',
      ],
    ].map(([platform, platformLabel, title], index) => ({
      id: `full-name-${index}`,
      type: 'dsp_match',
      platform,
      platformLabel,
      title,
      subtitle: 'Matched from release credits',
      externalUrl: `https://example.com/full-name-${index}`,
      confidence: 0.92,
    })),
  },
};
