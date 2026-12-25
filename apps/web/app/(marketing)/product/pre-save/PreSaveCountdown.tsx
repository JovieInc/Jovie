'use client';

import { ReleaseArtworkImage } from '@/components/features/release/ReleaseArtworkImage';
import { ReleaseCountdown } from '@/components/features/release/ReleaseCountdown';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';
import { getPreSaveReleaseAt } from '@/data/preSaveCopy';

/**
 * Client island: the unreleased smart link page for the shared demo release,
 * as a phone shows it: cover, title, artist and the shipped countdown, which
 * keeps its own clock.
 */
export function PreSaveCountdown() {
  const releaseDate = new Date(getPreSaveReleaseAt());
  return (
    <div className='mx-auto flex w-full max-w-72 flex-col items-center px-2 pt-10'>
      <ReleaseArtworkImage
        src={FEATURE_DEMO_RELEASE.coverSrc}
        alt={`${FEATURE_DEMO_RELEASE.title} cover art`}
        size={272}
        priority
        className='w-full'
      />
      <div className='mt-4 text-center'>
        <p className='text-lg font-semibold leading-snug tracking-tight text-primary-token'>
          {FEATURE_DEMO_RELEASE.title}
        </p>
        <p className='mt-1 text-sm text-secondary-token'>
          {FEATURE_DEMO_RELEASE.artist}
        </p>
      </div>
      <div
        data-testid='pre-save-countdown'
        className='mt-5 flex w-full items-center justify-center py-3'
      >
        <ReleaseCountdown releaseDate={releaseDate} compact />
      </div>
    </div>
  );
}
