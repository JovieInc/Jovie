'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  IconButton,
} from '@jovie/ui';
import { RotateCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { LibraryLinkAccess } from '@/components/features/library/LibraryLinkAccess';
import { toast } from '@/components/feedback';
import { CopyableUrlRow } from '@/components/molecules/CopyableUrlRow';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/molecules/inspector';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import {
  DEFAULT_LIBRARY_ASSET_VISIBILITY,
  formatLibraryAssetShareDisplayUrl,
  type LibraryAssetShareViewModel,
  type LibraryAssetVisibility,
} from '@/lib/library/asset-share';
import {
  buildLibraryAssetShareRequestBody,
  requestLibraryAssetShareMutation,
} from '@/lib/library/asset-share/client-mutations';
import { releaseItemLink } from '@/lib/library/item-link';
import { isReadablePublicProfile } from '@/lib/synthetic/private-launch-fixture';

function accessDescription(blocker: string | null, onProfile: boolean) {
  if (!blocker)
    return onProfile
      ? "Anyone can open it. It's on your profile."
      : 'Anyone can open it.';
  if (blocker.startsWith('Opens ')) {
    const date = new Date(blocker.slice(6)).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    return `Opens to everyone on ${date}.`;
  }
  if (blocker === 'Only people with the key can open it') {
    return 'Only people you send it to can open it.';
  }
  if (blocker === 'Needs approval') return 'Approve the release to open it.';
  if (blocker === 'Publish the draft first')
    return 'Publish the draft to open it.';
  return `${blocker} to open it.`;
}

export function LibraryAssetSharePanel({
  asset,
  profileId,
  artistHandle,
  disabled,
  initialShare,
  access,
  onShareChange,
  onSharePrivately,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly profileId: string | null;
  readonly artistHandle: string | null;
  readonly disabled: boolean;
  readonly access?: {
    readonly reset?: {
      readonly open: boolean;
      readonly onOpenChange: (open: boolean) => void;
    };
    readonly disabled: boolean;
    readonly onValueChange: (
      value: LibraryReleaseAsset['profileVisibility']
    ) => void;
  };
  readonly initialShare?: LibraryAssetShareViewModel | null;
  readonly onShareChange: (
    assetId: string,
    share: LibraryAssetShareViewModel
  ) => void;
  /** Multi-file sharing; lives on this link row, not as its own button. */
  readonly onSharePrivately?: () => void;
}) {
  const [share, setShare] = useState<LibraryAssetShareViewModel | null>(
    initialShare ?? null
  );
  const profile = useOptionalDashboardData()?.selectedProfile;
  const [resetOpen, setResetOpen] = useState(false);
  const release = (asset.itemKind ?? 'release') === 'release';
  const link = releaseItemLink({ ...asset, share });
  const needsShare = release
    ? Boolean(link?.blocker && !share?.accessToken)
    : !share?.shareUrl;
  const [isEnsuring, setIsEnsuring] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);
  const [hasEnsureFailed, setHasEnsureFailed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRetryFocus = useRef(false);

  useEffect(() => {
    setShare(initialShare ?? null);
    setHasEnsureFailed(false);
  }, [initialShare, profileId, artistHandle]);

  const applyShare = useCallback(
    (nextShare: LibraryAssetShareViewModel) => {
      setShare(nextShare);
      onShareChange(asset.id, nextShare);
    },
    [asset.id, onShareChange]
  );

  const ensureShare = useCallback(async () => {
    if (!profileId || !artistHandle || disabled) return null;

    setHasEnsureFailed(false);
    setIsEnsuring(true);
    try {
      const nextShare = await requestLibraryAssetShareMutation(
        '/api/library/asset-share',
        'POST',
        buildLibraryAssetShareRequestBody(asset, profileId)
      );
      if (!nextShare.shareUrl?.trim()) throw new Error('Missing share URL');
      applyShare(nextShare);
      return nextShare;
    } catch {
      setHasEnsureFailed(true);
      toast.error('Unable to load share link right now');
      return null;
    } finally {
      setIsEnsuring(false);
    }
  }, [applyShare, artistHandle, asset, disabled, profileId]);

  useEffect(() => {
    if (
      disabled ||
      !profileId ||
      !artistHandle ||
      !needsShare ||
      isEnsuring ||
      hasEnsureFailed
    ) {
      return;
    }

    void ensureShare();
  }, [
    artistHandle,
    disabled,
    ensureShare,
    hasEnsureFailed,
    isEnsuring,
    profileId,
    needsShare,
  ]);

  const handleVisibilityToggle = useCallback(
    async (isPublic: boolean) => {
      if (!profileId || !artistHandle) {
        throw new Error('Missing profile context');
      }

      const visibility: LibraryAssetVisibility = isPublic
        ? 'public'
        : 'private';
      const nextShare = await requestLibraryAssetShareMutation(
        '/api/library/asset-share',
        'PATCH',
        buildLibraryAssetShareRequestBody(asset, profileId, { visibility })
      );
      applyShare(nextShare);
    },
    [applyShare, artistHandle, asset, profileId]
  );

  const handleRevoke = useCallback(async () => {
    if (!profileId || !artistHandle) return;

    setIsRevoking(true);
    try {
      const nextShare = await requestLibraryAssetShareMutation(
        '/api/library/asset-share/revoke',
        'POST',
        buildLibraryAssetShareRequestBody(asset, profileId)
      );
      applyShare(nextShare);
      toast.success(
        release
          ? 'Access reset. The previous key no longer works.'
          : 'Previous link disabled. A new link is ready.'
      );
    } catch {
      toast.error('Unable to disable the current share link');
    } finally {
      setIsRevoking(false);
    }
  }, [applyShare, artistHandle, asset, profileId, release]);

  const visibility = share?.visibility ?? DEFAULT_LIBRARY_ASSET_VISIBILITY;
  const hasProfileContext = Boolean(profileId && artistHandle);
  const shareUrl = release ? link?.copy : share?.shareUrl?.trim();
  const linkStatus = !hasProfileContext
    ? 'Select a profile to share'
    : hasEnsureFailed
      ? 'Could not load link'
      : 'Generating link...';
  const overflowBusy = isEnsuring || isRevoking;

  useEffect(() => {
    if (!restoreRetryFocus.current || isEnsuring) return;
    const panel = panelRef.current;
    const activeElement = document.activeElement;
    if (activeElement === document.body || panel?.contains(activeElement)) {
      panel?.querySelector<HTMLButtonElement>('button')?.focus();
    }
    restoreRetryFocus.current = false;
  }, [isEnsuring, share]);

  const overflowItems = useMemo<OverflowMenuItem[]>(() => {
    const items: OverflowMenuItem[] = [];
    if (!hasProfileContext) return items;

    if (onSharePrivately) {
      items.push({
        id: 'share-privately',
        label: 'Share Files',
        onSelect: onSharePrivately,
      });
    }
    if (!shareUrl) return items;

    if (!release)
      items.push({
        id: 'visibility',
        label:
          visibility === 'public'
            ? 'Switch to Link-Only Sharing'
            : 'Switch to Public Link',
        disabled: overflowBusy,
        onSelect: () => {
          handleVisibilityToggle(visibility !== 'public').catch(() => {
            toast.error('Unable to change share visibility right now');
          });
        },
      });

    if (release ? link?.blocker : visibility === 'private') {
      items.push({
        id: 'revoke',
        label: isRevoking
          ? 'Resetting...'
          : release
            ? 'Reset Access'
            : 'Disable Current Share Link',
        variant: 'destructive',
        separatorBefore: true,
        disabled: overflowBusy,
        onSelect: () => {
          if (release) setResetOpen(true);
          else handleRevoke().catch(() => {});
        },
      });
    }

    return items;
  }, [
    handleRevoke,
    release,
    link?.blocker,
    handleVisibilityToggle,
    hasProfileContext,
    isRevoking,
    onSharePrivately,
    overflowBusy,
    shareUrl,
    visibility,
  ]);

  if (asset.visitorBlocker)
    return <VisitorNotice blocker={asset.visitorBlocker} />;
  if (disabled) return null;

  const row = (
    <div
      ref={panelRef}
      className='flex items-center gap-1.5'
      data-testid={`library-asset-share-${asset.id}`}
    >
      {shareUrl ? (
        <CopyableUrlRow
          url={link?.plain ?? shareUrl}
          onCopy={() => navigator.clipboard.writeText(shareUrl)}
          displayValue={formatLibraryAssetShareDisplayUrl(
            link?.plain ?? shareUrl
          )}
          size={release ? 'md' : 'sm'}
          surface={release ? 'boxed' : 'flat'}
          showOpen={false}
          valueClassName='font-sans'
          onCopyError={() => toast.error('Could not copy link')}
          testId={`library-asset-share-url-${asset.id}`}
          className='min-w-0 flex-1'
        />
      ) : (
        <div
          className='flex h-6 min-w-0 flex-1 items-center gap-1'
          data-testid={`library-asset-share-url-${asset.id}`}
        >
          <span
            role='status'
            className='min-w-0 flex-1 truncate text-xs text-secondary-token'
          >
            {linkStatus}
          </span>
          {hasEnsureFailed && hasProfileContext ? (
            <IconButton
              size='xs'
              variant='inline'
              aria-label='Retry Share Link'
              title='Retry share link'
              onClick={() => {
                restoreRetryFocus.current = true;
                void ensureShare();
              }}
            >
              <RotateCw />
            </IconButton>
          ) : null}
        </div>
      )}
      {release &&
      (access?.reset?.open ?? resetOpen) &&
      link?.copy &&
      link.blocker ? (
        <AlertDialog
          open
          onOpenChange={access?.reset?.onOpenChange ?? setResetOpen}
        >
          <AlertDialogContent aria-modal='true'>
            <AlertDialogTitle>Reset Access?</AlertDialogTitle>
            <AlertDialogDescription>
              People with the previous private link will lose access. Send them
              the new link to restore it.
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                destructive
                disabled={isRevoking}
                onClick={() => void handleRevoke()}
              >
                Reset Access
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      {!(release && access?.reset) && overflowItems.length > 0 ? (
        <OverflowMenu
          label={`Share link actions for ${asset.title}`}
          items={overflowItems}
          testId={`library-asset-share-overflow-${asset.id}`}
        />
      ) : null}
    </div>
  );

  if (!release || !access) return row;
  const onProfile = Boolean(
    profile &&
      profile.id === profileId &&
      profile.id === asset.profileId &&
      isReadablePublicProfile(artistHandle, profile) &&
      asset.status === 'released' &&
      asset.approvalStatus === 'approved' &&
      asset.profileVisibility === 'visible' &&
      !access.disabled
  );
  const archived = asset.lifecycleStatus === 'archived';
  return (
    <div className='space-y-1.5'>
      <LibraryLinkAccess
        value={asset.profileVisibility}
        onValueChange={access.onValueChange}
        disabled={archived || access.disabled}
      />
      {row}
      {link && (
        <p className='system-b-library-meta-text text-secondary-token'>
          {archived
            ? 'Restore the release to allow public access.'
            : accessDescription(link.blocker, onProfile)}
        </p>
      )}
    </div>
  );
}
