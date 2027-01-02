import { ReleaseArtworkImage } from '@/components/features/release/ReleaseArtworkImage';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';

/** The shared demo release, cover and title, above the product panel. */
export function FeatureReleaseHeader({
  coverSrc = FEATURE_DEMO_RELEASE.coverSrc,
}: Readonly<{ coverSrc?: string }>) {
  return (
    <div
      data-testid='feature-release-header'
      className='flex items-center gap-3'
    >
      <ReleaseArtworkImage
        src={coverSrc}
        alt=''
        size={48}
        className='size-12'
      />
      <div className='min-w-0'>
        <p className='truncate text-base font-semibold text-primary-token'>
          {FEATURE_DEMO_RELEASE.title}
        </p>
        <p className='truncate text-sm text-secondary-token'>
          {FEATURE_DEMO_RELEASE.details}
        </p>
      </div>
    </div>
  );
}
