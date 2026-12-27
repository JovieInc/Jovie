import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  ExternalLink,
  Link2,
  ListPlus,
  type LucideIcon,
  QrCode,
  Share2,
  Sparkles,
} from 'lucide-react';
import { RELEASE_CTAS } from '@/lib/creator/segment-registry';
import { resolvePrimaryShareTarget } from '@/lib/library/share-targets';
import { downloadWorkFile, downloadWorkQr } from '@/lib/library/work-menu';
import { defaultCopyText, defaultOpenUrl } from './library-browser-actions';
import { buildLibraryAskJovieDraft } from './library-chat-context';
import type { LibraryReleaseAsset } from './library-data';
import type {
  BuildLibraryEntityActionsOptions,
  LibraryEntityAction,
  LibraryEntityActionId,
  LibraryEntityLifecycleStatus,
} from './library-entity-actions';
import { buildShareAction } from './library-share-action';
import { isLibraryTakeAsset } from './library-take-assets';

export function isMediaFile(asset: LibraryReleaseAsset) {
  return (
    !isLibraryTakeAsset(asset) &&
    (asset.itemKind === 'video' ||
      asset.itemKind === 'image' ||
      asset.itemKind === 'audio')
  );
}

export function mediaOptions(
  asset: LibraryReleaseAsset,
  setTarget: (target: { videoId: string; releaseId: string | null }) => void,
  change: NonNullable<
    BuildLibraryEntityActionsOptions['onApprovalStatusChange']
  >,
  fallback: NonNullable<
    BuildLibraryEntityActionsOptions['lifecycle']
  >['onChange']
) {
  const onChange: typeof fallback = isMediaFile(asset)
    ? (file, status) =>
        change(file, status === 'archived' ? 'archived' : 'draft')
    : fallback;
  const onAttach =
    asset.source?.provider === 'youtube'
      ? () =>
          setTarget({
            videoId: asset.id.slice('youtube-'.length),
            releaseId: asset.linkedReleaseId ?? null,
          })
      : undefined;
  return { onChange, onAttach };
}
export function buildLifecycleAction({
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
        ? 'Restoring item'
        : 'Archiving item'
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

export function action(
  id: LibraryEntityActionId,
  label: string,
  icon: LucideIcon,
  onExecute?: LibraryEntityAction['onExecute'],
  children?: readonly LibraryEntityAction[]
): LibraryEntityAction {
  return {
    id,
    label,
    icon,
    authority: 'none',
    disabled: false,
    destructive: false,
    onExecute,
    children,
  };
}

function writingPrompt(kind: 'pitch' | 'caption') {
  const subject = kind === 'pitch' ? 'a Pitch' : 'a Caption';
  return [kind, `Write ${subject}`] as const;
}

const prompts = {
  released: [
    writingPrompt('pitch'),
    ['promotion', 'Plan Promotion'],
    ['posts', 'Draft Posts'],
    ['anything', 'Ask Anything'],
  ],
  upcoming: [
    ['week', RELEASE_CTAS.plan.text],
    writingPrompt('pitch'),
    ['announcement', 'Draft Announcement'],
  ],
  video: [writingPrompt('caption'), ['titles', 'Title Ideas']],
} as const;

export function draftActions(
  { asset, profileId, onAskJovie, onTask }: BuildLibraryEntityActionsOptions,
  state: keyof typeof prompts
) {
  const items: LibraryEntityAction[] = [];
  if (!profileId) return items;
  if (onAskJovie) {
    const context = buildLibraryAskJovieDraft(asset, profileId);
    items.push(
      action(
        'ask-jovie',
        'Ask Jovie',
        Sparkles,
        undefined,
        prompts[state].map(([key, label]) =>
          action(`ask:${key}`, label, Sparkles, () =>
            onAskJovie(
              key === 'anything' ? context : label + ' — ' + context,
              profileId
            )
          )
        )
      )
    );
  }
  if (onTask)
    items.push(
      action('add-task', 'Add Task…', ListPlus, () =>
        onTask(
          {
            title: asset.title,
            releaseId:
              state === 'video'
                ? (asset.linkedReleaseId ?? undefined)
                : asset.id,
          },
          profileId
        )
      )
    );
  return items;
}

export function fileActions(options: BuildLibraryEntityActionsOptions) {
  const {
    asset,
    openUrl = defaultOpenUrl,
    copyText = defaultCopyText,
  } = options;
  const take = isLibraryTakeAsset(asset);
  const video = asset.itemKind === 'video';
  const url =
    asset.primaryActionHref ||
    (take
      ? null
      : video
        ? asset.videoUrl
        : asset.itemKind === 'image'
          ? asset.artworkUrl
          : asset.previewUrl);
  const items: LibraryEntityAction[] = [];
  if (url) {
    items.push(
      action('open-primary', 'Open', ExternalLink, () => openUrl(url))
    );
    if (take || !video)
      items.push(
        action('download', 'Download', Download, () =>
          downloadWorkFile(url, asset.title)
        )
      );
  }
  if (take) return items;
  const link =
    asset.privacyStatus === 'private'
      ? null
      : (resolvePrimaryShareTarget(asset)?.url ??
        (url && /^https?:\/\//i.test(url) ? url : null));
  if (link)
    items.push(
      action('copy-share-link', 'Copy Link', Copy, () => copyText(link, 'link'))
    );
  const share =
    asset.privacyStatus === 'private'
      ? null
      : buildShareAction({ asset, copyText });
  if (share) items.push(share);
  else if (link)
    items.push(
      action('share', 'Share', Share2, undefined, [
        action('share:qr', 'Download QR Code', QrCode, () =>
          downloadWorkQr(link)
        ),
      ])
    );
  if (options.onAttach)
    items.push(
      action('attach', RELEASE_CTAS.attach.text, Link2, options.onAttach)
    );
  if (video) items.push(...draftActions(options, 'video'));
  const lifecycle = options.profileId && buildLifecycleAction(options);
  if (lifecycle) items.push(lifecycle);
  return items;
}
