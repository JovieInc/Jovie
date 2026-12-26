'use client';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useContext, useMemo } from 'react';
import {
  archiveLibraryRelease,
  restoreRelease,
} from '@/app/app/(shell)/dashboard/releases/actions';
import type { BuildLibraryEntityActionsOptions } from '@/app/app/(shell)/library/library-entity-actions';
import { useWorkDrafts } from '@/app/app/(shell)/library/useWorkDrafts';
import { toast } from '@/components/feedback';
import { useTrackAudioPlayer } from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import { updateLibraryProfileVisibility } from '@/lib/library/profile-visibility/client-mutations';
import { queryKeys } from '@/lib/queries';

export type ReleaseMenuHandlers = Pick<
  BuildLibraryEntityActionsOptions,
  'onTask' | 'onAskJovie' | 'onTogglePreview' | 'onApprovalStatusChange'
> & {
  playingId: string | null;
  changeAccess: NonNullable<
    BuildLibraryEntityActionsOptions['profileVisibility']
  >['onChange'];
  changeLifecycle: NonNullable<
    BuildLibraryEntityActionsOptions['lifecycle']
  >['onChange'];
};

export function useReleaseMenu() {
  const drafts = useWorkDrafts();
  const router = useRouter();
  const client = useContext(QueryClientContext);
  const { playbackState, toggleTrack } = useTrackAudioPlayer();
  const playingId = playbackState.isPlaying
    ? playbackState.activeTrackId
    : null;
  return useMemo<ReleaseMenuHandlers>(() => {
    async function update(
      {
        profileId,
        id,
      }: import('@/app/app/(shell)/library/library-data').LibraryReleaseAsset,
      save: () => Promise<unknown>
    ) {
      if (!profileId) return;
      try {
        await save();
        await client?.invalidateQueries({
          queryKey: queryKeys.releases.matrix(profileId),
        });
        await client?.invalidateQueries({
          queryKey: queryKeys.releases.detail(profileId, id),
        });
        router.refresh();
      } catch {
        toast.error('Unable to save changes');
      }
    }
    return {
      ...drafts,
      playingId,
      onTogglePreview: asset => {
        void toggleTrack({
          id: asset.id,
          title: asset.title,
          audioUrl: asset.previewUrl ?? undefined,
          artistName: asset.artist,
          artworkUrl: asset.artworkUrl,
        }).catch(() => toast.error('Unable to play preview'));
      },
      changeLifecycle: (asset, status) =>
        update(asset, () =>
          (status === 'archived' ? archiveLibraryRelease : restoreRelease)({
            releaseId: asset.id,
          })
        ),
      changeAccess: (asset, profileVisibility) =>
        update(asset, () =>
          updateLibraryProfileVisibility({
            profileId: asset.profileId ?? '',
            assetId: asset.id,
            itemKind: 'release',
            profileVisibility,
          })
        ),
      onApprovalStatusChange: (asset, approvalStatus) =>
        update(asset, async () => {
          const response = await fetch('/api/library/approval-status', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              profileId: asset.profileId,
              assetId: asset.id,
              itemKind: 'release',
              approvalStatus,
            }),
          });
          if (!response.ok) throw new Error('Status update failed');
        }),
    };
  }, [drafts, playingId, toggleTrack, router, client]);
}
