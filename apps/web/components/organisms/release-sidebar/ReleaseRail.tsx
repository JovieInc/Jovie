'use client';
import type { CommonDropdownItem } from '@jovie/ui';
import { useQuery } from '@tanstack/react-query';
import { EntityHeaderThumbnail } from '@/components/molecules/drawer/EntityHeader';
import { EntityRail } from '@/components/molecules/drawer/EntityRail';
import {
  ENTITY_RAIL_ENTITY_TABLE,
  type RailSection,
} from '@/components/molecules/drawer/entityRailConfig';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import { resolveItemLink } from '@/lib/library/item-link';
import { fetchReleaseAnalytics } from './ReleaseSmartLinkAnalytics';
import { fetchReleaseCreditsAction } from './release-credits-action';
import type { ReleaseSidebarAnalytics } from './types';

interface ReleaseData {
  id: string;
  title: string;
  artworkUrl?: string | null;
  smartLinkPath: string;
  releaseDate?: string | null;
  releaseType: string;
  status: string;
  totalDurationMs?: number | null;
  label?: string | null;
  upc?: string | null;
  primaryIsrc?: string | null;
  approvalStatus?: string | null;
  providers: readonly { key: string; url: string; label: string }[];
}
type ChangeVisibility = (value: 'Public' | 'Private') => Promise<void>;
interface Props {
  readonly release: ReleaseData;
  readonly artist: string;
  readonly tracks: number;
  readonly actions: CommonDropdownItem[];
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly blocker: string | null;
  readonly changeVisibility?: ChangeVisibility;
  readonly analyticsOverride?: ReleaseSidebarAnalytics | null;
  readonly showCredits?: boolean;
  readonly files?: RailSection[];
  readonly documents?: RailSection[];
  readonly extra?: RailSection[];
  readonly work?: boolean;
  readonly requestedTab?: string;
}
export function visibilityLabel(blocker: string | null) {
  if (!blocker) return 'Public';
  if (blocker === 'Only people with the key can open it') return 'Private';
  if (blocker.startsWith('Opens '))
    return (
      'Public on ' +
      new Date(blocker.slice(6)).toLocaleDateString('en-US', {
        timeZone: 'UTC',
        month: 'short',
        day: 'numeric',
      })
    );
  return blocker;
}
export function ReleaseRail({
  release,
  artist,
  tracks,
  actions,
  onClose,
  isOpen,
  blocker,
  changeVisibility,
  analyticsOverride,
  showCredits = true,
  files,
  documents,
  extra,
  work,
  requestedTab,
}: Props) {
  const analytics = useQuery({
    queryKey: ['release-analytics', release.id],
    queryFn: ({ signal }) => fetchReleaseAnalytics(release.id, signal),
    enabled: isOpen && analyticsOverride === undefined,
    staleTime: 30_000,
    retry: false,
  });
  const credits = useQuery({
    queryKey: ['release-credits', release.id],
    queryFn: async ({ signal }) => {
      signal.throwIfAborted();
      const result = await fetchReleaseCreditsAction(release.id);
      signal.throwIfAborted();
      return result;
    },
    enabled: isOpen && showCredits,
    staleTime: 30_000,
    retry: false,
  });
  const counts =
    analyticsOverride === undefined ? analytics.data : analyticsOverride;
  const address = resolveItemLink(release.smartLinkPath);
  const seconds =
    release.totalDurationMs == null
      ? null
      : Math.floor(release.totalDurationMs / 1000);
  const kind = work ? 'work' : 'release';
  const details: RailSection[] = [
    {
      kind: 'properties',
      items: [
        {
          label: 'Release Date',
          value: release.releaseDate
            ? new Date(release.releaseDate).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                timeZone: 'UTC',
              })
            : null,
        },
        {
          label: 'Type',
          value:
            release.releaseType.charAt(0).toUpperCase() +
            release.releaseType.slice(1),
        },
        { label: 'Tracks', value: tracks },
        {
          label: 'Length',
          value:
            seconds == null
              ? null
              : Math.floor(seconds / 60) +
                ':' +
                String(seconds % 60).padStart(2, '0'),
        },
        { label: 'Label', value: release.label },
        {
          label: 'UPC',
          value: release.upc,
          copyValue: release.upc ?? undefined,
        },
        {
          label: 'ISRC',
          value: release.primaryIsrc,
          copyValue: release.primaryIsrc ?? undefined,
        },
        ...(showCredits ? (credits.data ?? []) : [])
          .filter(group => group.role !== 'main_artist' && group.entries.length)
          .map(group => ({
            label: group.label,
            value: formatReleaseArtistLine(
              group.entries.map(entry => entry.name)
            ),
          })),
        { label: 'Approval', value: release.approvalStatus },
      ],
    },
  ];
  if (showCredits && credits.isError)
    details.push({
      kind: 'text',
      label: 'Credits',
      retry: () => void credits.refetch(),
    });
  if (analyticsOverride === undefined && analytics.isError)
    details.push({
      kind: 'text',
      label: 'Analytics',
      retry: () => void analytics.refetch(),
    });
  return (
    <EntityRail
      requestedTab={requestedTab}
      entityType={kind}
      itemId={release.id}
      isOpen={isOpen}
      onClose={onClose}
      data-testid={work ? 'library-asset-drawer' : 'release-sidebar'}
      data={ENTITY_RAIL_ENTITY_TABLE[kind]({
        identity: {
          title: release.title,
          who: [
            artist,
            release.status.charAt(0).toUpperCase() + release.status.slice(1),
          ]
            .filter(Boolean)
            .join(' · '),
          picture: (
            <EntityHeaderThumbnail
              variant='artwork'
              size={56}
              name={release.title}
              src={release.artworkUrl}
            />
          ),
        },
        keyValues: [
          { label: 'Total Clicks', value: counts?.totalClicks },
          { label: 'Last 7 Days', value: counts?.last7DaysClicks },
        ],
        primary: address
          ? {
              kind: 'link',
              url: address.plain,
              visibility: visibilityLabel(blocker),
              changeVisibility,
            }
          : undefined,
        actions,
        details: [...details, ...(extra ?? [])],
        files,
        documents,
        providers: release.providers
          .filter(p => p.url.trim())
          .map(p => ({ provider: p.key, label: p.label, url: p.url })),
      })}
    />
  );
}
