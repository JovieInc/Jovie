import { ImageryStage } from '@/components/marketing/ImageryStage';
import { getMarketingExportImage } from '@/lib/screenshots/registry';
import { cn } from '@/lib/utils';

const capture = (scenario: string, alt: string) => {
  const image = getMarketingExportImage(scenario);
  return {
    scenario,
    src: image.publicUrl,
    width: image.width,
    height: image.height,
    alt,
  };
};

export const HOMEPAGE_REAL_CAPTURES = {
  releases: capture(
    'release-catalog-desktop',
    'Ivo Lindqvist’s releases in Jovie.'
  ),
  mobileReleases: capture(
    'release-catalog-mobile',
    'Ivo Lindqvist’s releases in Jovie.'
  ),
  profile: capture(
    'demo-artist-profile-release-mobile',
    'Ivo Lindqvist’s public profile featuring Night Ferry.'
  ),
  signup: capture(
    'demo-artist-profile-signup-mobile',
    'Get Updates by email from Ivo Lindqvist.'
  ),
  releasePage: capture(
    'release-landing-mobile',
    'Listen to Night Ferry in your music app.'
  ),
  audience: capture(
    'audience-overview-desktop',
    'Ivo Lindqvist’s audience growth.'
  ),
  mobileAudience: capture(
    'audience-overview-mobile',
    'Ivo Lindqvist’s audience growth.'
  ),
} as const;

export type HomepageRealCaptureId = keyof typeof HOMEPAGE_REAL_CAPTURES;

// Each phone frame is about 400 CSS pixels wide before the stage transforms.
const PHONE_CAPTURE_WIDTH = 400;

/** One real capture, filling its frame from the top-left corner. */
export function RealCapture({
  capture,
  sizes,
  priority,
  decorative,
  className,
}: Readonly<{
  capture: HomepageRealCaptureId;
  sizes?: string;
  priority?: boolean;
  /** True when a parent already names the image for assistive tech. */
  decorative?: boolean;
  className?: string;
}>) {
  const image = HOMEPAGE_REAL_CAPTURES[capture];
  // Desktop art follows the viewport. Phone art has a fixed frame, so two
  // density candidates are enough instead of a full viewport-width srcset.
  const sizing = sizes
    ? { fill: true, sizes }
    : {
        width: PHONE_CAPTURE_WIDTH,
        height: Math.round((PHONE_CAPTURE_WIDTH * image.height) / image.width),
      };
  return (
    <ImageryStage
      src={image.src}
      alt={decorative ? '' : image.alt}
      {...sizing}
      priority={priority}
      quality={90}
      data-real-capture={capture}
      className={cn('hv3-capture', className)}
    />
  );
}
