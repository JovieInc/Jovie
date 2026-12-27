'use client';

import { useCallback, useState } from 'react';
import { toast } from '@/components/feedback';
import { updateLibraryProfileVisibility } from '@/lib/library/profile-visibility/client-mutations';
import { getLibraryItemKind, type LibraryReleaseAsset } from './library-data';
export function useLibraryVisibility(profileId?: string | null) {
  const [visibilityOverrides, setProfileVisibilityOverrides] = useState<
    Record<string, LibraryReleaseAsset['profileVisibility']>
  >({});
  const [savingVisibilityIds, setProfileVisibilitySavingIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const changeVisibility = useCallback(
    async function saveVisibility(
      asset: LibraryReleaseAsset,
      profileVisibility: LibraryReleaseAsset['profileVisibility'],
      reportFailure = false
    ) {
      if (!profileId || profileVisibility === asset.profileVisibility) {
        return;
      }

      setProfileVisibilitySavingIds(previous =>
        new Set(previous).add(asset.id)
      );
      try {
        const saved = await updateLibraryProfileVisibility({
          profileId,
          assetId: asset.id,
          itemKind: getLibraryItemKind(asset),
          profileVisibility,
        });
        setProfileVisibilityOverrides(previous => ({
          ...previous,
          [asset.id]: saved,
        }));
        if (
          profileVisibility === 'hidden' &&
          getLibraryItemKind(asset) === 'release'
        ) {
          toast.success(
            'Private. Posted links will no longer open without a key.',
            {
              action: {
                label: 'Undo',
                onClick: () => {
                  void saveVisibility(
                    { ...asset, profileVisibility: 'hidden' },
                    'visible'
                  );
                },
              },
            }
          );
        }
      } catch (error) {
        if (reportFailure) throw error;
        toast.error('Unable to update profile visibility right now');
        setProfileVisibilityOverrides(previous => ({
          ...previous,
          [asset.id]: asset.profileVisibility,
        }));
      } finally {
        setProfileVisibilitySavingIds(previous => {
          const next = new Set(previous);
          next.delete(asset.id);
          return next;
        });
      }
    },
    [profileId]
  );

  return {
    visibilityOverrides,
    savingVisibilityIds,
    changeVisibility,
  };
}
