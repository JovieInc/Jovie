import type { ReactNode } from 'react';
import { Icon } from '@/components/atoms/Icon';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { toast } from '@/components/feedback';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { buildCopyMenuItems } from '@/features/ui/CopyableField';
import type { ProviderKey, ReleaseViewModel } from '@/lib/discography/types';
import { getDspDisplayName, requireDspDisplayName } from '@/lib/dsp-registry';
import { requestReleaseCopy } from '@/lib/library/artist-copy';
import { resolveItemLink } from '@/lib/library/item-link';
import {
  getTrackedShareIcon,
  groupTrackedPresetsBySource,
} from '@/lib/share/tracked-sources';
import { getBaseUrl } from '@/lib/utils/platform-detection';
import { ALL_UTM_PRESETS, buildUTMContext, buildUTMUrl } from '@/lib/utm';
import { SCHEDULED_SMART_LINK_LOCK_LABEL } from '../release-provider-matrix/smart-link-gating';

// Only the clipboard receives the result. Keep it out of menu props,
// analytics, and clipboard fallbacks that put text into the DOM.
export async function copyReleaseLink(release: ReleaseViewModel) {
  if (release.visitorBlocker) throw new Error(release.visitorBlocker.message);
  const { profileId, id: releaseId, title, smartLinkPath: path } = release;
  const url =
    profileId === 'demo-profile' || profileId === 'demo-founder-profile'
      ? resolveItemLink(path)?.plain
      : await requestReleaseCopy({ profileId, releaseId, title, path });
  if (!url) throw new Error('Link unavailable');
  await navigator.clipboard.writeText(url);
}

export async function copyReleaseFromMenu(release: ReleaseViewModel) {
  try {
    await copyReleaseLink(release);
    toast.success(`${release.title} smart link copied`, {
      id: `smart-link-copy-${release.id}`,
    });
  } catch {
    toast.error('Unable to copy link');
  }
}

const menuIcon = (
  name:
    | 'PencilLine'
    | 'Link2'
    | 'Hash'
    | 'ExternalLink'
    | 'Lock'
    | 'Clock'
    | 'Music'
    | 'Sparkles'
    | 'Trash2'
    | 'Copy'
    | 'Check'
    | 'FileText'
    | 'AlarmClock'
    | 'CheckCircle'
) => <Icon name={name} className='h-3.5 w-3.5' />;

const RELEASE_STATUS_OPTIONS: ReadonlyArray<{
  value: ReleaseViewModel['status'];
  label: string;
  icon: 'FileText' | 'AlarmClock' | 'CheckCircle';
}> = [
  { value: 'draft', label: 'Draft', icon: 'FileText' },
  { value: 'scheduled', label: 'Scheduled', icon: 'AlarmClock' },
  { value: 'released', label: 'Released', icon: 'CheckCircle' },
];

/**
 * Platform icon for a provider's "Open in..." action.
 *
 * Uses SocialIcon (brand-shaped monochrome SVG) so the Spotify / Apple Music /
 * YouTube Music / Deezer entries in the release row menu match the platform
 * icons already used in the sibling "Tracked Links" submenu, instead of a
 * generic ExternalLink.
 *
 * Falls back to ExternalLink for providers without a SocialIcon entry so new
 * providers degrade gracefully.
 */
const SOCIAL_ICON_PROVIDERS = new Set<ProviderKey>([
  'spotify',
  'apple_music',
  'youtube',
  'deezer',
]);

function providerSocialIcon(provider: ProviderKey): string | null {
  if (!SOCIAL_ICON_PROVIDERS.has(provider)) return null;
  if (provider === 'youtube') return 'youtube_music';
  return getDspDisplayName(provider) ? provider : null;
}

const providerMenuIcon = (provider: ProviderKey): ReactNode => {
  const platform = providerSocialIcon(provider);
  if (!platform) {
    return menuIcon('ExternalLink');
  }
  return <SocialIcon platform={platform} className='h-3.5 w-3.5' />;
};

function providerMenuLabel(provider: ProviderKey): string {
  if (provider === 'youtube') return requireDspDisplayName('youtube_music');
  return getDspDisplayName(provider) ?? provider;
}

export interface BuildReleaseActionsOptions {
  readonly release: ReleaseViewModel;
  readonly onEdit: (release: ReleaseViewModel) => void;
  readonly onCopy: (
    path: string,
    label: string,
    testId: string
  ) => Promise<string | void>;
  readonly artistName?: string | null;
  /** Smart link lock check (Pro feature gating) */
  readonly isSmartLinkLocked?: (releaseId: string) => boolean;
  readonly getSmartLinkLockReason?: (
    releaseId: string
  ) => 'scheduled' | 'cap' | null;
  /** Delete handler — when provided, a delete action is included */
  readonly onDelete?: (releaseId: string) => void;
  /** QR code handler — when provided, a QR code copy action is included */
  readonly onCopyQrCode?: () => void;
  /** Custom icon for QR code action (lucide-react QrCode is not in the Icon atom) */
  readonly qrCodeIcon?: ReactNode;
  readonly canGenerateAlbumArt?: boolean;
  readonly onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  readonly onGeneratePitch?: (release: ReleaseViewModel) => void;
  /** Status change handler — when provided, an inline status submenu is included */
  readonly onChangeStatus?: (
    release: ReleaseViewModel,
    status: ReleaseViewModel['status']
  ) => void;
}

/** Shared row + detail-rail capabilities. Both surfaces must receive one set. */
export type ReleaseActionCapabilities = Pick<
  BuildReleaseActionsOptions,
  'onDelete' | 'onChangeStatus' | 'isSmartLinkLocked' | 'getSmartLinkLockReason'
>;

function buildPrimaryCopySmartLinkItem(
  opts: Pick<BuildReleaseActionsOptions, 'release'> & {
    locked: boolean;
    lockReason: 'scheduled' | 'cap' | null;
  }
): ContextMenuItemType {
  const { release, locked, lockReason } = opts;

  if (release.visitorBlocker)
    return {
      id: 'copy-smart-link',
      label: release.visitorBlocker.message,
      icon: menuIcon('Lock'),
      disabled: true,
      onClick: () => {},
    };
  if (locked) {
    return {
      id: 'copy-smart-link',
      label:
        lockReason === 'scheduled'
          ? SCHEDULED_SMART_LINK_LOCK_LABEL
          : 'Smart link (Pro)',
      icon: menuIcon(lockReason === 'scheduled' ? 'Clock' : 'Lock'),
      disabled: true,
      onClick: () => {},
    };
  }

  return {
    id: 'copy-smart-link',
    label: 'Copy Smart Link',
    icon: menuIcon('Copy'),
    onClick: () => {
      void copyReleaseFromMenu(release);
    },
  };
}

function buildShareItems(
  opts: Pick<
    BuildReleaseActionsOptions,
    'release' | 'onCopy' | 'artistName' | 'onCopyQrCode' | 'qrCodeIcon'
  > & {
    locked: boolean;
    smartLinkUrl: string;
  }
): ContextMenuItemType[] {
  const {
    release,
    onCopy,
    artistName,
    onCopyQrCode,
    qrCodeIcon,
    locked,
    smartLinkUrl,
  } = opts;

  if (locked || !release.isPublicLink || /[?#]/.test(release.smartLinkPath)) {
    return [];
  }

  const items: ContextMenuItemType[] = [];

  const trackedContext = buildUTMContext({
    smartLinkUrl,
    releaseSlug: release.slug,
    releaseTitle: release.title,
    artistName,
    releaseDate: release.releaseDate,
  });
  const utmShareItems: ContextMenuItemType[] = [
    {
      id: 'tracked-share-submenu',
      label: 'Tracked Links',
      icon: menuIcon('Link2'),
      items: groupTrackedPresetsBySource(ALL_UTM_PRESETS).map(sourceGroup => {
        if (sourceGroup.presets.length === 1) {
          const preset = sourceGroup.presets[0];
          return {
            id: `tracked-${preset.id}`,
            label: sourceGroup.label,
            icon: getTrackedShareIcon(sourceGroup.source),
            onClick: () => {
              const result = buildUTMUrl({
                url: smartLinkUrl,
                params: preset.params,
                context: trackedContext,
              });
              void onCopy(
                result.url.replace(getBaseUrl(), ''),
                preset.label,
                `tracked-share-${preset.id}-${release.id}`
              );
            },
          } satisfies ContextMenuItemType;
        }

        const sourceIcon = getTrackedShareIcon(sourceGroup.source);
        return {
          id: `tracked-group-${sourceGroup.source}`,
          label: sourceGroup.label,
          icon: sourceIcon,
          items: sourceGroup.presets.map(
            preset =>
              ({
                id: `tracked-${preset.id}`,
                label: preset.label,
                icon: sourceIcon,
                onClick: () => {
                  const result = buildUTMUrl({
                    url: smartLinkUrl,
                    params: preset.params,
                    context: trackedContext,
                  });
                  void onCopy(
                    result.url.replace(getBaseUrl(), ''),
                    preset.label,
                    `tracked-share-${preset.id}-${release.id}`
                  );
                },
              }) satisfies ContextMenuItemType
          ),
        } satisfies ContextMenuItemType;
      }),
    },
  ];

  if (utmShareItems.length > 0) {
    items.push(...utmShareItems);
  }

  if (release.hasVideoLinks) {
    items.push({
      id: 'copy-sounds-link',
      label: 'Copy Use Sound Link',
      icon: menuIcon('Music'),
      onClick: () => {
        void onCopy(
          `${release.smartLinkPath}/sounds`,
          `${release.title} sounds link`,
          `sounds-link-copy-${release.id}`
        );
      },
    });
  }

  if (onCopyQrCode) {
    items.push({
      id: 'copy-qr-code',
      label: 'Copy QR Code',
      icon: qrCodeIcon,
      onClick: onCopyQrCode,
    });
  }

  return items;
}

/**
 * Canonical builder for release action menus.
 *
 * Returns `ContextMenuItemType[]` that works with:
 * - Right-click context menus (via `TableContextMenu`)
 * - Ellipsis action button dropdowns (via `convertContextMenuItems`)
 * - Sidebar overflow menus (via `convertToCommonDropdownItems`)
 */
export function buildReleaseActions({
  release,
  onEdit,
  onCopy,
  artistName,
  isSmartLinkLocked,
  getSmartLinkLockReason,
  onDelete,
  onCopyQrCode,
  qrCodeIcon,
  canGenerateAlbumArt,
  onGenerateAlbumArt,
  onGeneratePitch,
  onChangeStatus,
}: BuildReleaseActionsOptions): ContextMenuItemType[] {
  const locked = isSmartLinkLocked?.(release.id) ?? false;
  const lockReason = getSmartLinkLockReason?.(release.id) ?? null;
  const smartLinkUrl = `${getBaseUrl()}${release.smartLinkPath}`;
  const copySmartLinkItem = buildPrimaryCopySmartLinkItem({
    release,
    locked,
    lockReason,
  });
  const shareItems = buildShareItems({
    release,
    onCopy,
    artistName,
    onCopyQrCode,
    qrCodeIcon,
    locked,
    smartLinkUrl,
  });

  const metadataItems = buildCopyMenuItems([
    { id: 'release-id', label: 'Release ID', value: release.id },
    release.lyrics?.trim()
      ? { id: 'lyrics', label: 'Lyrics', value: release.lyrics.trim() }
      : null,
    release.upc ? { id: 'upc', label: 'UPC', value: release.upc } : null,
    release.primaryIsrc
      ? { id: 'isrc', label: 'ISRC', value: release.primaryIsrc }
      : null,
  ]);

  // ── Group 1: Primary edit/create actions ──
  const items: ContextMenuItemType[] = [
    {
      id: 'edit',
      label: 'Edit Release Links',
      icon: menuIcon('PencilLine'),
      onClick: () => onEdit(release),
    },
    ...(canGenerateAlbumArt && onGenerateAlbumArt
      ? [
          {
            id: 'generate-album-art',
            label: 'Generate Album Art',
            icon: menuIcon('Sparkles'),
            onClick: () => onGenerateAlbumArt(release),
          } satisfies ContextMenuItemType,
        ]
      : []),
    ...(onGeneratePitch
      ? [
          {
            id: 'generate-pitch',
            label: 'Generate Pitch',
            icon: menuIcon('Sparkles'),
            onClick: () => onGeneratePitch(release),
          } satisfies ContextMenuItemType,
        ]
      : []),
    { type: 'separator' },
    // ── Group 2: Share / copy / open ──
    copySmartLinkItem,
  ];

  // Share submenu only when there are additional share options
  // (tracked links, Use Sound, QR code) beyond the primary copy.
  if (shareItems.length > 0) {
    items.push({
      id: 'share-link',
      label: 'Share Link',
      icon: menuIcon('Link2'),
      items: shareItems,
    });
  }

  items.push({
    id: 'copy-metadata',
    label: 'Copy Metadata',
    icon: menuIcon('Hash'),
    items: metadataItems,
  });

  // ── Status submenu (inline lifecycle change) ──
  if (onChangeStatus) {
    const currentStatus = RELEASE_STATUS_OPTIONS.find(
      option => option.value === release.status
    );
    items.push({
      id: 'release-status',
      label: `Status: ${currentStatus?.label ?? release.status}`,
      icon: menuIcon(currentStatus?.icon ?? 'FileText'),
      items: RELEASE_STATUS_OPTIONS.map(option => {
        const isCurrent = option.value === release.status;
        return {
          id: `status-${option.value}`,
          label: option.label,
          icon: menuIcon(isCurrent ? 'Check' : option.icon),
          disabled: isCurrent,
          onClick: () => onChangeStatus(release, option.value),
        } satisfies ContextMenuItemType;
      }),
    });
  }

  // ── External provider links ──
  const supportedProviders = new Set<ProviderKey>([
    'spotify',
    'apple_music',
    'youtube',
    'deezer',
  ]);
  const externalProviders = release.providers.filter(
    p => supportedProviders.has(p.key) && p.url
  );

  if (externalProviders.length === 1) {
    // Flatten a single-provider "Open in" submenu to a top-level action
    const provider = externalProviders[0];
    items.push({
      id: 'open-release',
      label: `Open in ${providerMenuLabel(provider.key)}`,
      icon: providerMenuIcon(provider.key),
      onClick: () => {
        globalThis.open(provider.url, '_blank', 'noopener,noreferrer');
      },
    });
  } else if (externalProviders.length > 1) {
    items.push({
      id: 'open-release',
      label: 'Open In',
      icon: menuIcon('ExternalLink'),
      items: externalProviders.map(provider => ({
        id: `open-${provider.key}`,
        label: `Open in ${providerMenuLabel(provider.key)}`,
        icon: providerMenuIcon(provider.key),
        onClick: () => {
          globalThis.open(provider.url, '_blank', 'noopener,noreferrer');
        },
      })),
    });
  }

  // ── Group 3: Destructive ──
  if (onDelete) {
    items.push(
      { type: 'separator' },
      {
        id: 'delete',
        label: 'Delete Release',
        icon: menuIcon('Trash2'),
        destructive: true,
        onClick: () => onDelete(release.id),
      }
    );
  }

  return items;
}
