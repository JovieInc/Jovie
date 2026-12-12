'use client';

import { InspectorSection } from '@/components/molecules/inspector';
import type {
  LibraryPostReleaseBundle,
  LibraryPresenceFindingView,
} from '@/lib/library/post-release-types';
import type { LibraryReleaseAsset } from './library-data';
import { PostReleasePanel } from './PostReleasePanel';
import { ReleaseDocumentsPanel } from './ReleaseDocumentsPanel';

export function WorkInspectorDocumentsAndActivity({
  asset,
  documentsVisible,
  activityVisible,
  open,
  profileId,
  bundle,
  onFindingChange,
}: Readonly<{
  asset: LibraryReleaseAsset;
  documentsVisible: boolean;
  activityVisible: boolean;
  open: boolean;
  profileId: string | null;
  bundle: LibraryPostReleaseBundle;
  onFindingChange: (finding: LibraryPresenceFindingView) => void;
}>) {
  return (
    <>
      {documentsVisible && profileId ? (
        <InspectorSection title='Documents' className='py-3'>
          <ReleaseDocumentsPanel
            key={`${profileId}:${asset.id}`}
            profileId={profileId}
            releaseId={asset.id}
          />
        </InspectorSection>
      ) : null}
      {activityVisible ? (
        <InspectorSection title='Activity'>
          <PostReleasePanel
            key={asset.id}
            asset={asset}
            creatorProfileId={profileId}
            bundle={bundle}
            onFindingChange={onFindingChange}
            disabled={!open}
          />
        </InspectorSection>
      ) : null}
    </>
  );
}
