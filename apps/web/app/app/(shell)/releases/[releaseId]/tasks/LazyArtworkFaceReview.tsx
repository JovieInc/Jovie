'use client';

import dynamic from 'next/dynamic';
import type { ArtworkFaceReviewPanelProps } from './ArtworkFaceReviewPanel';

const ArtworkFaceReviewPanel = dynamic(
  () =>
    import('./ArtworkFaceReviewPanel').then(
      module => module.ArtworkFaceReviewPanel
    ),
  {
    ssr: false,
    loading: () => (
      <p role='status' className='px-3 text-sm text-secondary-token'>
        Loading artwork face review…
      </p>
    ),
  }
);

export function LazyArtworkFaceReview(props: ArtworkFaceReviewPanelProps) {
  return <ArtworkFaceReviewPanel {...props} />;
}
