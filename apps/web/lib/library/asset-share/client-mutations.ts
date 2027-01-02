'use client';

import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { getLibraryItemKind } from '@/app/app/(shell)/library/library-data';

export { requestLibraryAssetShareMutation } from './share-mutation';

export function buildLibraryAssetShareRequestBody(
  asset: LibraryReleaseAsset,
  profileId: string,
  extra: Record<string, unknown> = {}
) {
  return {
    profileId,
    assetId: asset.id,
    itemKind: getLibraryItemKind(asset),
    title: asset.title,
    smartLinkPath: asset.smartLinkPath,
    ...extra,
  };
}
