'use client';

import '@/styles/system-b-app.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ReleaseFaceApprovals } from '@/components/features/dashboard/release-tasks/ReleaseFaceApprovals';
import { ReleaseTaskPage } from '@/components/features/dashboard/release-tasks/ReleaseTaskPage';
import { WorkInspectorActions } from '@/components/features/library/WorkInspectorActions';
import { queryKeys } from '@/lib/queries/keys';
import { LIBRARY_CATALOG_FIXTURE_ASSETS } from './LibraryCatalogRenderFixture';

const [catalogRelease] = LIBRARY_CATALOG_FIXTURE_ASSETS;
if (!catalogRelease) throw new Error('Library release fixture is missing');

const video = {
  ...catalogRelease,
  id: 'fixture-music-video',
  title: 'Night Ferry (Official Video)',
  releaseType: 'music_video',
} as const;

export function ReleaseFaceApprovalsRenderFixture() {
  const [client] = useState(() => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    queryClient.setQueryData(queryKeys.releaseTasks.byRelease(video.id), []);
    queryClient.setQueryData(['release-catalog', 'v1'], []);
    queryClient.setQueryData(['release-skill-clusters', 'v1'], []);
    return queryClient;
  });

  return (
    <QueryClientProvider client={client}>
      <div className='flex h-dvh flex-col bg-base text-primary-token'>
        <div className='p-3'>
          <WorkInspectorActions
            asset={video}
            canPublish={false}
            showSharingActions={false}
            onSharePrivately={() => {}}
          />
        </div>
        <ReleaseTaskPage
          profileId='fixture-profile'
          releaseId={video.id}
          releaseTitle={video.title}
          faceApprovals={
            <ReleaseFaceApprovals
              initialFaces={{
                approved: ['Vocalist at 0:12'],
                unapproved: ['Crowd member at 0:38'],
              }}
              initialRevision={1}
              save={async ({ revision }) => ({
                ok: true,
                revision: revision + 1,
              })}
            />
          }
        />
      </div>
    </QueryClientProvider>
  );
}
