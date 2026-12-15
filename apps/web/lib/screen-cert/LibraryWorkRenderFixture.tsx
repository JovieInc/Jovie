'use client';

import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { document as fixtureDocument } from '@/app/app/(shell)/library/creator-document-test-fixture';
import { LibrarySurface } from '@/app/app/(shell)/library/LibrarySurface';
import {
  buildLibraryDocumentAssets,
  buildLibraryMerchAssets,
  buildLibraryYouTubeAssets,
  type LibraryReleaseAsset,
} from '@/app/app/(shell)/library/library-data';
import { NuqsProvider } from '@/components/providers/NuqsProvider';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import { LIBRARY_CATALOG_FIXTURE_ASSETS } from './LibraryCatalogRenderFixture';
import {
  LIBRARY_WORK_FIXTURE_RELEASE_ID,
  LIBRARY_WORK_FIXTURE_VERSIONS,
  LIBRARY_WORK_FIXTURE_WORK_REF,
} from './library-work-versions-fixture';

const FIXTURE_ARTIST = 'Fixture Artist';

// Built by the same mappers the Work page loader uses, so each row carries
// the fields production rows carry.
const [FIXTURE_MERCH_ASSET] = buildLibraryMerchAssets(
  [
    {
      id: 'fixture-merch-tee',
      status: 'live',
      title: 'Take Me Over Tee',
      description: 'Heavyweight tee with the single artwork.',
      productType: 'T-Shirt',
      primaryImageUrl: '',
      mockupUrls: [],
      retailPriceCents: 3_200,
      artistPayoutPerUnitEstimateCents: 1_150,
      jovieMarginPerUnitEstimateCents: 450,
      sellable: true,
      sellabilityReasons: [],
      rankScore: 1,
      position: 1,
      pinned: false,
      createdAt: '2026-04-20T00:00:00.000Z',
      updatedAt: '2026-04-28T00:00:00.000Z',
      publishedAt: '2026-04-28T00:00:00.000Z',
    },
  ],
  FIXTURE_ARTIST
);
const [FIXTURE_VIDEO_ASSET] = buildLibraryYouTubeAssets(
  [
    {
      id: 'fixture-video',
      videoId: 'fixture-video-id',
      title: 'Night Drive (Official Video)',
      url: 'https://www.youtube.invalid/watch?v=fixture-video-id',
      publishedAt: '2026-05-02T00:00:00.000Z',
      durationSeconds: 215,
      contentType: 'music_video',
      classificationConfidence: null,
      thumbnailUrl: null,
      privacyStatus: 'public',
      releaseLink: null,
    },
  ],
  FIXTURE_ARTIST
);

/**
 * Every Work row kind the capture must paint: the three catalog release
 * states, a live merch product, a YouTube video and a private script.
 * Presentation only: no request, mutation or provider read.
 */
// The inspector's "Open" action is a Next link, which a production build
// prefetches as soon as it paints. A made-up smart link 404s that prefetch,
// so the Work rows open the public release render, a page this build serves.
export const LIBRARY_WORK_FIXTURE_SMART_LINK = '/renders/streams-latest';

// The selected release carries a uuid so the Files tab resolves its version
// stack, which the fixture client seeds into its cache, so no request runs.
const FIXTURE_SELECTED_TITLE = 'Take Me Over';

export const LIBRARY_WORK_FIXTURE_ASSETS: readonly LibraryReleaseAsset[] = [
  ...LIBRARY_CATALOG_FIXTURE_ASSETS.map(asset => ({
    ...asset,
    ...(asset.title === FIXTURE_SELECTED_TITLE
      ? { id: LIBRARY_WORK_FIXTURE_RELEASE_ID }
      : {}),
    smartLinkPath: LIBRARY_WORK_FIXTURE_SMART_LINK,
  })),
  ...(FIXTURE_MERCH_ASSET ? [FIXTURE_MERCH_ASSET] : []),
  ...(FIXTURE_VIDEO_ASSET ? [FIXTURE_VIDEO_ASSET] : []),
  ...buildLibraryDocumentAssets(
    [
      {
        ...fixtureDocument,
        title: 'Night Drive script',
        kind: 'script',
        plainText:
          'Streetlights pass over the windshield.\nThe radio fades into the first verse.',
      },
    ],
    FIXTURE_ARTIST,
    new Map([[`document-${fixtureDocument.id}`, 'needs_review']])
  ),
];

/** A client whose cache already holds the selected work's version stack. */
function createFixtureQueryClient(): QueryClient {
  const client = new QueryClient();
  const key = workVersionsQueryKey(LIBRARY_WORK_FIXTURE_WORK_REF);
  client.setQueryDefaults(key, { staleTime: Number.POSITIVE_INFINITY });
  client.setQueryData(key, LIBRARY_WORK_FIXTURE_VERSIONS);
  return client;
}

/** Where the app shell paints the registered Work inspector. */
function WorkInspectorSlot() {
  const panel = useRightPanel();
  return (
    <aside
      aria-label='Work inspector'
      data-testid='library-work-render-inspector'
      className='min-w-0 lg:shrink-0'
    >
      {panel}
    </aside>
  );
}

/**
 * The real Work page (`LibrarySurface`) over fixture assets, with the shell's
 * right panel beside it. No profile id or handle, so no share, sync or
 * approval request is ever made.
 */
export function LibraryWorkRenderFixture() {
  const [queryClient] = useState(createFixtureQueryClient);
  return (
    <div
      // Capture clicks as soon as it sees this marker. The server already
      // paints the rows, but they can only handle input after hydration.
      ref={node =>
        node?.setAttribute('data-testid', 'library-work-render-fixture')
      }
      className='flex min-h-screen flex-col bg-base text-primary-token lg:flex-row'
    >
      {/* The shell layout mounts this adapter; Work's search lives in ?q=. */}
      <NuqsProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <RightPanelProvider>
              <div className='flex min-w-0 flex-1 flex-col'>
                <LibrarySurface assets={LIBRARY_WORK_FIXTURE_ASSETS} />
              </div>
              <WorkInspectorSlot />
            </RightPanelProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </NuqsProvider>
    </div>
  );
}
