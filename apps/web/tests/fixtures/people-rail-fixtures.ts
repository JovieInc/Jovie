import type { DspPresenceItem } from '@/app/app/(shell)/dashboard/presence/actions';
import type { LinkRow } from '@/app/app/(shell)/links/links-model';
import type {
  ProfilesWorkspaceData,
  ProfileWorkspaceConnectorRow,
  ProfileWorkspaceSurfaceRow,
} from '@/components/features/presence/types';
import { APP_ROUTES } from '@/constants/routes';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import type { EditableContact } from '@/types/contacts';

export const railCases = ['full', 'new', 'long'] as const;
type RailCase = (typeof railCases)[number];

const title = 'Vellum Kite';
const longTitle = `${title} ${'Cloudglass Observatory '.repeat(6)}${'Quill'.repeat(24)}`;
const observed = '2026-01-12T10:00:00Z';
const address = 'https://share.example.test/vellum-kite';
const destination = 'https://music.example.test/vellum-kite';

export function peopleRailFixture(variant: RailCase) {
  const sparse = variant === 'new';
  const long = variant === 'long';
  const name = long ? longTitle : title;

  const contact: EditableContact = {
    id: 'fixture-contact',
    creatorProfileId: 'fixture-artist',
    role: sparse ? 'other' : 'management',
    isActive: true,
    sortOrder: 0,
    territories: sparse ? [] : ['North America', 'Europe'],
    isNew: sparse,
    personName: sparse ? null : long ? longTitle : 'Quill Bramblewick',
    companyName: sparse ? null : 'Cloudglass Bureau',
    email: sparse ? null : 'quill@example.test',
    phone: sparse ? null : '+12025550123',
    preferredChannel: sparse ? null : 'email',
  };

  const profile: ProfileWorkspaceSurfaceRow = {
    id: 'fixture-surface',
    rowType: 'surface',
    kind: 'social',
    platform: 'instagram',
    label: name,
    handle: sparse ? null : long ? '@' + 'quill'.repeat(30) : '@vellumkite',
    identityPhoto: sparse
      ? undefined
      : {
          url: 'https://images.example.test/current.png',
          source: 'public_metadata',
          kind: 'profile',
          observedAt: observed,
          freshness: 'current',
          verified: false,
        },
    url: destination,
    trackedUrl: sparse ? null : address,
    qualificationStatus: sparse ? 'suggested' : 'qualified',
    isOfficial: !sparse,
    monitoringState: sparse ? 'paused' : 'active',
    rank: sparse ? null : 3,
    previousRank: sparse ? null : 5,
    lastObservedAt: sparse ? null : observed,
    identityEvidence: sparse
      ? undefined
      : {
          sourceCount: 2,
          sourceTypes: ['social', 'website'],
          confidence: 0.94,
        },
  };

  const match: DspPresenceItem = {
    matchId: 'fixture-match',
    providerId: 'spotify',
    externalArtistName: sparse ? null : name,
    externalArtistUrl: sparse ? null : destination,
    externalArtistImageUrl: null,
    confidenceScore: sparse ? null : 0.92,
    confidenceBreakdown: null,
    matchingIsrcCount: sparse ? 0 : 8,
    status: sparse ? 'suggested' : 'confirmed',
    matchSource: sparse ? null : 'isrc_discovery',
    confirmedAt: sparse ? null : observed,
  };

  const link: LinkRow = {
    id: sparse ? 'profile' : long ? 'social-kite' : 'source-kite',
    jovieUrl:
      variant === 'full' ? 'https://share.example.test/s/kite' : address,
    title: name,
    type: sparse ? 'Profile' : 'Social',
    destination: sparse ? address : destination,
    status: 'active',
    clicks: sparse ? null : long ? 0 : 128,
    clicksLabel: variant === 'full' ? 'scans' : 'clicks',
    campaign: variant !== 'full' ? null : 'Glasshouse postcards',
    utmSummary: variant !== 'full' ? null : 'postcard / print / glasshouse',
    entityHref: long ? null : APP_ROUTES.CHAT_PROFILE_PANEL,
    createdAt: sparse ? null : observed,
  };

  const analytics: DashboardAnalyticsResponse = sparse
    ? {
        profile_views: 0,
        top_cities: [],
        top_countries: [],
        top_referrers: [],
      }
    : {
        profile_views: 1240,
        unique_users: 680,
        subscribers: 41,
        total_clicks: 128,
        listen_clicks: 72,
        tip_link_visits: long ? 0 : 6,
        top_cities: [{ city: long ? longTitle : 'Kite Hollow', count: 140 }],
        top_countries: [{ country: 'Glass Isles', count: 140 }],
        top_referrers: [
          { referrer: '', count: 90 },
          { referrer: name, count: 50 },
        ],
        top_links: [{ id: link.id, url: address, clicks: 128 }],
      };

  const connector: ProfileWorkspaceConnectorRow = {
    id: 'fixture-connector',
    rowType: 'connector',
    kind: 'connector',
    platform: 'gmail',
    label: name,
    handle: sparse ? null : 'kite@example.test',
    url: APP_ROUTES.SETTINGS_CONNECTORS,
    status: sparse ? 'not_connected' : 'connected',
    monitoringState: sparse ? 'paused' : 'active',
  };
  const workspace: ProfilesWorkspaceData = {
    profileId: contact.creatorProfileId,
    artist: {
      name,
      username: 'vellumkite',
      avatarUrl: sparse ? null : 'https://images.example.test/proposed.png',
      isPublic: !sparse,
    },
    rows: [profile, connector],
    monitoringLimit: null,
    monitoredCount: sparse ? 0 : 1,
    qualifiedShare: sparse ? null : 1,
    bestJovieRank: null,
    lastObservedAt: profile.lastObservedAt,
    providerAvailable: true,
  };
  const addConnection = {
    input: sparse
      ? ''
      : long
        ? `https://example.test/${'quill'.repeat(36)}`
        : 'https://example.test/kite',
    suggestedCount: sparse ? 0 : 2,
  };
  const photoSync = {
    data: workspace,
    row: profile,
    platformPhoto: profile.identityPhoto,
  };

  return {
    name,
    contact,
    profile,
    match,
    link,
    analytics,
    connector,
    workspace,
    addConnection,
    photoSync,
  };
}
