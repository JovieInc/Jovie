import { artistCopyUrl } from '@/lib/library/artist-copy';
import { releaseItemLink } from '@/lib/library/item-link';
import { resolvePrimaryShareTarget } from '@/lib/library/share-targets';
import { defaultCopyText, defaultOpenUrl } from './library-browser-actions';
import { buildLibraryAskJovieDraft } from './library-chat-context';
import { buildPrivatePromotionAction } from './library-promotion-action';
import { buildResetAction, buildShareAction } from './library-share-action';

export { buildLibraryAskJovieDraft } from './library-chat-context';

import {
  Archive,
  ArchiveRestore,
  Check,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FilePlus,
  FileSpreadsheet,
  Files,
  FolderOpen,
  ImageIcon,
  Link2,
  type LucideIcon,
  Pause,
  PlayCircle,
  Share2,
  Sparkles,
  Video,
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

export const LIBRARY_ENTITY_ACTION_ORDER = [
  'approval-status',
  'profile-visibility',
  'play-preview',
  'open-video',
  'open-artwork',
  'open-primary',
  'copy',
  'share',
  'files-documents',
  'ask-jovie',
  'draft-promotion',
  'reset-access',
  'archive',
  'restore',
] as const;

export type ReleaseFileAction =
  | 'documents'
  | 'new-document'
  | 'import-thematic'
  | 'view-files';

export type LibraryEntityActionId =
  | ReleaseFileAction
  | (typeof LIBRARY_ENTITY_ACTION_ORDER)[number]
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
  readonly onReleaseFileAction?: (action: ReleaseFileAction) => void;
  readonly onShareFiles?: () => void;
  readonly onResetAccess?: () => void;
  readonly onTogglePreview: (asset: LibraryReleaseAsset) => void;
  readonly onApprovalStatusChange: (
    asset: LibraryReleaseAsset,
    approvalStatus: LibraryApprovalStatus
  ) => Promise<void>;
  readonly onAskJovie?: (draft: string, profileId: string) => void;
  readonly openUrl?: (url: string) => void;
  /** `label` names what was copied, for the confirmation toast. */
  readonly copyText?: (value: string, label?: string) => void | Promise<void>;
}

function buildLifecycleAction({
  asset,
  profileId,
  lifecycle,
}: Pick<
  BuildLibraryEntityActionsOptions,
  'asset' | 'profileId' | 'lifecycle'
>): LibraryEntityAction | null {
  if (!lifecycle) return null;

  const isArchived = lifecycle.value === 'archived';
  const nextStatus: LibraryEntityLifecycleStatus = isArchived
    ? 'active'
    : 'archived';
  const unavailableReason = !profileId
    ? 'Requires an owned creator profile'
    : lifecycle.isSaving
      ? isArchived
        ? 'Restoring release'
        : 'Archiving release'
      : undefined;

  return {
    id: isArchived ? 'restore' : 'archive',
    label: isArchived ? 'Restore' : 'Archive',
    icon: isArchived ? ArchiveRestore : Archive,
    authority: 'profile-owner',
    disabled: Boolean(unavailableReason),
    disabledReason: unavailableReason,
    destructive: !isArchived,
    onExecute: () => lifecycle.onChange(asset, nextStatus),
  };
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
    label: release ? 'Link' : 'Visibility',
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
          : () => onApprovalStatusChange(asset, status),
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

/** Editable context only; labels never substitute for authoritative object identity. */
export function buildLibraryEntityActions({
  asset,
  profileId,
  isPreviewPlaying,
  isApprovalSaving,
  profileVisibility,
  lifecycle,
  onTogglePreview,
  onShareFiles,
  onReleaseFileAction,
  onResetAccess,
  onApprovalStatusChange,
  onAskJovie,
  openUrl = defaultOpenUrl,
  copyText = defaultCopyText,
}: BuildLibraryEntityActionsOptions): LibraryEntityAction[] {
  const primaryHref = asset.primaryActionHref ?? asset.smartLinkPath;
  const openPrimary: LibraryEntityAction = {
    id: 'open-primary',
    label: asset.primaryActionLabel ?? 'Open Smart Link',
    icon: ExternalLink,
    authority: 'none',
    disabled: false,
    destructive: false,
    onExecute: () => openUrl(primaryHref),
  };
  // A private take has no approval, profile or archive state to change.
  if (isLibraryTakeAsset(asset)) {
    return [openPrimary, buildCopyAction({ asset, copyText })];
  }
  const actions: LibraryEntityAction[] = [
    buildApprovalActions({
      asset,
      profileId,
      isApprovalSaving,
      onApprovalStatusChange,
    }),
  ];
  const isPrivateDocument = asset.itemKind === 'document';
  const profileVisibilityAction = buildProfileVisibilityAction({
    asset,
    profileId,
    profileVisibility,
  });
  if (!isPrivateDocument && profileVisibilityAction) {
    actions.push(profileVisibilityAction);
  }

  if (asset.previewUrl) {
    actions.push({
      id: 'play-preview',
      label: isPreviewPlaying ? 'Pause Preview' : 'Play Preview',
      icon: isPreviewPlaying ? Pause : PlayCircle,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => onTogglePreview(asset),
    });
  }

  const videoUrl = asset.videoUrl;
  if (videoUrl) {
    actions.push({
      id: 'open-video',
      label: 'Open Video',
      icon: Video,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => openUrl(videoUrl),
    });
  }

  const artworkUrl = asset.artworkUrl;
  if (artworkUrl) {
    actions.push({
      id: 'open-artwork',
      label: 'Open Artwork',
      icon: ImageIcon,
      authority: 'none',
      disabled: false,
      destructive: false,
      onExecute: () => openUrl(artworkUrl),
    });
  }

  actions.push(openPrimary, buildCopyAction({ asset, copyText }));
  const song = profileId && (asset.itemKind ?? 'release') === 'release';
  const shareAction = buildShareAction({
    asset,
    copyText,
    onShareFiles: song ? onShareFiles : undefined,
  });
  if (!isPrivateDocument && shareAction) actions.push(shareAction);

  if (onReleaseFileAction && (asset.itemKind ?? 'release') === 'release') {
    const entries: readonly [ReleaseFileAction, string, LucideIcon][] = [
      ['documents', 'Documents', FileCheck2],
      ['new-document', 'New Document', FilePlus],
      ['import-thematic', 'Import Thematic CSV', FileSpreadsheet],
      ['view-files', 'Files', Files],
    ];
    actions.push({
      id: 'files-documents',
      label: 'Files & Documents',
      icon: FolderOpen,
      authority: 'none',
      disabled: false,
      destructive: false,
      children: entries.map(([id, label, icon]) => ({
        id,
        label,
        icon,
        authority: id === 'view-files' ? 'none' : 'profile-owner',
        disabled: id !== 'view-files' && !profileId,
        destructive: false,
        onExecute: () => onReleaseFileAction(id),
      })),
    });
  }

  actions.push({
    id: 'ask-jovie',
    label: 'Ask Jovie',
    icon: Sparkles,
    authority: 'none',
    disabled: !profileId || !onAskJovie,
    disabledReason: !profileId
      ? 'Select a creator profile'
      : !onAskJovie
        ? 'Chat is unavailable'
        : undefined,
    destructive: false,
    onExecute: () => {
      if (!profileId || !onAskJovie) return;
      onAskJovie(buildLibraryAskJovieDraft(asset, profileId), profileId);
    },
  });

  if (isPrivateDocument) return actions;
  const promo = buildPrivatePromotionAction(asset, profileId, openUrl);
  if (promo) actions.push(promo);

  const reset = song && onResetAccess && buildResetAction(asset, onResetAccess);
  if (reset) actions.push(reset);
  const lifecycleAction = buildLifecycleAction({
    asset,
    profileId,
    lifecycle,
  });
  if (lifecycleAction) {
    actions.push(lifecycleAction);
  }
  return actions;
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
  const danger = actions.findIndex(action => action.destructive);
  if (danger > 0) items.splice(danger, 0, { type: 'separator' });
  return items;
}
