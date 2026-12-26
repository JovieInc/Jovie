import { toast } from '@/components/feedback';
import { catalogReleaseStatus } from '@/lib/discography/release-phase';
import { artistCopyUrl } from '@/lib/library/artist-copy';
import { releaseItemLink } from '@/lib/library/item-link';
import { resolvePrimaryShareTarget } from '@/lib/library/share-targets';
import { downloadWorkQr } from '@/lib/library/work-menu';
import type { WorkTaskDraft } from '@/lib/tasks/work-draft';
import { defaultCopyText, defaultOpenUrl } from './library-browser-actions';
import { buildLibraryAskJovieDraft } from './library-chat-context';
import { hasVerifiedLibraryAudioPreview } from './library-data';
import { buildResetAction, buildShareAction } from './library-share-action';
import {
  action,
  buildLifecycleAction,
  draftActions,
  fileActions,
} from './library-work-actions';

export { buildLibraryAskJovieDraft } from './library-chat-context';

import {
  Check,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Link2,
  type LucideIcon,
  Pause,
  PlayCircle,
  QrCode,
  Share2,
  Sparkles,
} from 'lucide-react';
import { createElement, isValidElement, type ReactNode } from 'react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import {
  formatLibraryApprovalStatus,
  LIBRARY_APPROVAL_STATUSES,
  type LibraryApprovalStatus,
} from '@/lib/library/approval-status';
import type { LibraryReleaseAsset } from './library-data';
import { isLibraryTakeAsset } from './library-take-assets';

export type LibraryEntityActionId =
  | 'approval-status'
  | 'profile-visibility'
  | 'play-preview'
  | 'open-primary'
  | 'copy'
  | 'share'
  | 'ask-jovie'
  | 'draft-promotion'
  | 'reset-access'
  | 'archive'
  | 'restore'
  | 'download'
  | 'attach'
  | 'add-task'
  | 'open-in'
  | 'details'
  | 'copy-lyrics'
  | `open:${string}`
  | `ask:${string}`
  | `approval-status:${LibraryApprovalStatus}`
  | `profile-visibility:${LibraryEntityProfileVisibility}`
  | 'copy-share-link'
  | `share:${string}`
  | 'copy-title'
  | 'copy-artist'
  | 'copy-upc'
  | 'copy-isrc'
  | `utm-share-${string}`;

export type LibraryEntityActionAuthority = 'none' | 'profile-owner';
export type LibraryEntityProfileVisibility = 'visible' | 'hidden';
export type LibraryEntityLifecycleStatus = 'active' | 'archived';

export interface LibraryEntityAction {
  readonly id: LibraryEntityActionId;
  readonly label: string;
  readonly icon: LucideIcon | ReactNode;
  readonly authority: LibraryEntityActionAuthority;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly destructive: boolean;
  readonly onExecute?: () => void | Promise<void>;
  readonly children?: readonly LibraryEntityAction[];
}

export interface BuildLibraryEntityActionsOptions {
  readonly asset: LibraryReleaseAsset;
  readonly profileId: string | null;
  readonly isPreviewPlaying: boolean;
  readonly isApprovalSaving: boolean;
  readonly profileVisibility?: {
    readonly value: LibraryEntityProfileVisibility;
    readonly isSaving: boolean;
    readonly onChange: (
      asset: LibraryReleaseAsset,
      visibility: LibraryEntityProfileVisibility
    ) => Promise<void>;
  };
  readonly lifecycle?: {
    readonly value: LibraryEntityLifecycleStatus;
    readonly isSaving: boolean;
    readonly onChange: (
      asset: LibraryReleaseAsset,
      status: LibraryEntityLifecycleStatus
    ) => Promise<void>;
  };
  readonly onTask?: (draft: WorkTaskDraft, profileId: string) => void;
  readonly onAttach?: () => void;
  readonly locked?: boolean;
  readonly onCopyRelease?: () => Promise<void>;
  readonly onShareFiles?: () => void;
  readonly onResetAccess?: () => void;
  readonly onTogglePreview?: (asset: LibraryReleaseAsset) => void;
  readonly onApprovalStatusChange?: (
    asset: LibraryReleaseAsset,
    approvalStatus: LibraryApprovalStatus
  ) => Promise<void>;
  readonly onAskJovie?: (draft: string, profileId: string) => void;
  readonly openUrl?: (url: string) => void;
  /** `label` names what was copied, for the confirmation toast. */
  readonly copyText?: (value: string, label?: string) => void | Promise<void>;
}

function selectedCheck() {
  return createElement(Check, { role: 'img', 'aria-label': 'selected' });
}

function buildProfileVisibilityAction({
  asset,
  profileId,
  profileVisibility,
}: Pick<
  BuildLibraryEntityActionsOptions,
  'asset' | 'profileId' | 'profileVisibility'
>): LibraryEntityAction | null {
  if (!profileVisibility) return null;
  const release = (asset.itemKind ?? 'release') === 'release';
  const options = release
    ? (['hidden', 'visible'] as const)
    : (['visible', 'hidden'] as const);
  const labels = release
    ? { hidden: 'Private', visible: 'Public' }
    : { hidden: 'Hidden from Profile', visible: 'Shown on Profile' };

  const unavailableReason = !profileId
    ? 'Requires an owned creator profile'
    : profileVisibility.isSaving
      ? release
        ? 'Saving link access'
        : 'Saving profile visibility'
      : undefined;

  return {
    id: 'profile-visibility',
    label: release ? 'Link Access' : 'Visibility',
    icon: release ? Link2 : Eye,
    authority: 'profile-owner',
    disabled: false,
    destructive: false,
    children: options.map(visibility => {
      const isCurrent = visibility === profileVisibility.value;
      const icon = visibility === 'visible' ? Eye : EyeOff;
      const check = release ? selectedCheck() : Check;
      return {
        id: `profile-visibility:${visibility}`,
        label: labels[visibility],
        icon: isCurrent ? check : icon,
        authority: 'profile-owner',
        disabled: Boolean(unavailableReason) || (!release && isCurrent),
        disabledReason:
          unavailableReason ??
          (!release && isCurrent ? 'Current profile visibility' : undefined),
        destructive: false,
        onExecute: isCurrent
          ? undefined
          : () => profileVisibility.onChange(asset, visibility),
      } satisfies LibraryEntityAction;
    }),
  };
}

function buildApprovalActions({
  asset,
  profileId,
  isApprovalSaving,
  onApprovalStatusChange,
}: Pick<
  BuildLibraryEntityActionsOptions,
  'asset' | 'profileId' | 'isApprovalSaving' | 'onApprovalStatusChange'
>): LibraryEntityAction {
  const unavailableReason = !profileId
    ? 'Requires an owned creator profile'
    : isApprovalSaving
      ? 'Saving approval status'
      : undefined;

  return {
    id: 'approval-status',
    label: 'Status',
    icon: FileCheck2,
    authority: 'profile-owner',
    disabled: false,
    destructive: false,
    children: LIBRARY_APPROVAL_STATUSES.map(status => {
      const isCurrent = status === asset.approvalStatus;
      return {
        id: `approval-status:${status}`,
        label: formatLibraryApprovalStatus(status),
        icon: isCurrent ? selectedCheck() : Circle,
        authority: 'profile-owner',
        disabled: Boolean(unavailableReason),
        disabledReason: unavailableReason,
        destructive: false,
        onExecute: isCurrent
          ? undefined
          : () => onApprovalStatusChange?.(asset, status),
      };
    }),
  };
}

function buildCopyAction({
  asset,
  copyText,
}: Pick<BuildLibraryEntityActionsOptions, 'asset'> & {
  readonly copyText: NonNullable<BuildLibraryEntityActionsOptions['copyText']>;
}): LibraryEntityAction {
  const children: LibraryEntityAction[] = [];
  const shareUrl = resolvePrimaryShareTarget(asset)?.url;

  if (shareUrl || (asset.profileId && releaseItemLink(asset))) {
    children.push({
      id: 'copy-share-link',
      label: 'Share Link',
      icon: Share2,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: async () => copyText(shareUrl ?? (await artistCopyUrl(asset))),
    });
  }

  children.push({
    id: 'copy-title',
    label: 'Title',
    icon: Copy,
    authority: 'none',
    disabled: false,
    destructive: false,
    onExecute: () => copyText(asset.title),
  });

  if (asset.artist && asset.artist !== 'Unknown Artist') {
    children.push({
      id: 'copy-artist',
      label: 'Artist',
      icon: Copy,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => copyText(asset.artist),
    });
  }

  if (asset.primaryIsrc) {
    const primaryIsrc = asset.primaryIsrc;
    children.push({
      id: 'copy-isrc',
      label: 'ISRC',
      icon: Copy,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => copyText(primaryIsrc),
    });
  }

  if (asset.upc) {
    const upc = asset.upc;
    children.push({
      id: 'copy-upc',
      label: 'UPC',
      icon: Copy,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => copyText(upc),
    });
  }

  return {
    id: 'copy',
    label: 'Copy',
    icon: Copy,
    authority: 'none',
    disabled: false,
    destructive: false,
    children,
  };
}

function releaseShare(
  options: BuildLibraryEntityActionsOptions,
  publicUrl?: string
) {
  const {
    asset,
    copyText = defaultCopyText,
    onShareFiles,
    onResetAccess,
  } = options;
  const share = buildShareAction({ asset, copyText, onShareFiles });
  const children = [...(share?.children ?? [])].filter(
    item =>
      item.id !== 'share:video' && (publicUrl || item.id !== 'share:smart_link')
  );
  if (publicUrl)
    children.push(
      action('share:qr', 'Download QR Code', QrCode, () =>
        downloadWorkQr(publicUrl)
      )
    );
  const visibility = options.profileId && buildProfileVisibilityAction(options);
  if (visibility) children.push(visibility);
  const details: LibraryEntityAction[] = [];
  for (const [key, label, value] of [
    ['isrc', 'ISRC', asset.primaryIsrc],
    ['upc', 'UPC', asset.upc],
    ['lyrics', 'Lyrics', asset.lyrics?.trim()],
  ] as const) {
    if (value)
      details.push(
        action(`copy-${key}`, 'Copy ' + label, Copy, () =>
          copyText(value, label)
        )
      );
  }
  if (details.length)
    children.push(action('details', 'Details', FileCheck2, undefined, details));
  const reset = onResetAccess && buildResetAction(asset, onResetAccess);
  if (reset) children.push({ ...reset, label: 'Reset Access…' });
  return children.length
    ? action('share', 'Share', Share2, undefined, children)
    : null;
}

export function buildLibraryEntityActions(
  options: BuildLibraryEntityActionsOptions
): LibraryEntityAction[] {
  const {
    asset,
    profileId,
    isPreviewPlaying,
    onTogglePreview,
    openUrl = defaultOpenUrl,
    copyText = defaultCopyText,
  } = options;
  if (asset.itemKind === 'document') return [];
  if (asset.itemKind === 'merch') {
    const open = asset.primaryActionHref;
    return [
      buildApprovalActions(options),
      buildProfileVisibilityAction(options),
      open
        ? action(
            'open-primary',
            asset.primaryActionLabel ?? 'Open',
            ExternalLink,
            () => openUrl(open)
          )
        : null,
      buildCopyAction({ asset, copyText }),
      buildShareAction({ asset, copyText }),
      profileId && options.onAskJovie
        ? action('ask-jovie', 'Ask Jovie', Sparkles, () =>
            options.onAskJovie?.(
              buildLibraryAskJovieDraft(asset, profileId),
              profileId
            )
          )
        : null,
      buildLifecycleAction(options),
    ].filter((item): item is LibraryEntityAction => Boolean(item));
  }
  if (
    isLibraryTakeAsset(asset) ||
    (asset.itemKind && asset.itemKind !== 'release')
  )
    return fileActions(options);
  const out =
    catalogReleaseStatus(asset.status, asset.releaseDate ?? undefined) ===
    'released';
  const link = releaseItemLink(asset);
  const publicUrl =
    link && !link.blocker && !options.locked && asset.isPublicLink !== false
      ? link.plain
      : undefined;
  const items: LibraryEntityAction[] = [];
  if (!options.locked && link && (out ? profileId || link.copy : publicUrl)) {
    items.push(
      action(
        'copy-share-link',
        out ? 'Copy Link' : 'Copy Countdown Link',
        Copy,
        options.onCopyRelease ??
          (async () => {
            try {
              await copyText(publicUrl ?? (await artistCopyUrl(asset)), 'link');
            } catch {
              toast.error('Unable to copy link');
            }
          })
      )
    );
  }
  if (out) {
    const share = releaseShare(options, publicUrl);
    if (share) items.push(share);
    if (onTogglePreview && hasVerifiedLibraryAudioPreview(asset))
      items.push(
        action(
          'play-preview',
          isPreviewPlaying ? 'Pause Preview' : 'Play Preview',
          isPreviewPlaying ? Pause : PlayCircle,
          () => onTogglePreview(asset)
        )
      );
  }
  items.push(...draftActions(options, out ? 'released' : 'upcoming'));
  if (out && asset.providers.length)
    items.push(
      action(
        'open-in',
        'Open In',
        ExternalLink,
        undefined,
        asset.providers.map(provider =>
          action(`open:${provider.key}`, provider.label, ExternalLink, () =>
            openUrl(provider.url)
          )
        )
      )
    );
  if (profileId && options.onApprovalStatusChange)
    items.push(buildApprovalActions(options));
  const lifecycle = profileId && buildLifecycleAction(options);
  if (lifecycle) items.push(lifecycle);
  return items;
}

function toContextMenuItem(action: LibraryEntityAction): ContextMenuItemType {
  const icon = isValidElement(action.icon)
    ? action.icon
    : createElement(action.icon as LucideIcon, {
        className: 'h-3.5 w-3.5',
        'aria-hidden': true,
      });

  if (action.children) {
    return {
      id: action.id,
      label: action.label,
      icon,
      disabled: action.disabled,
      items: action.children.map(toContextMenuItem),
    };
  }

  return {
    id: action.id,
    label: action.label,
    icon,
    disabled: action.disabled,
    subText: action.disabledReason,
    destructive: action.destructive,
    onClick: () => void action.onExecute?.(),
  };
}

export function libraryEntityActionsToContextMenuItems(
  actions: readonly LibraryEntityAction[]
): ContextMenuItemType[] {
  const items = actions.map(toContextMenuItem);
  const danger = actions.findIndex(
    action => action.destructive || action.id === 'restore'
  );
  if (danger > 0) items.splice(danger, 0, { type: 'separator' });
  return items;
}
