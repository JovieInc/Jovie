import { ImageryStage } from '@/components/marketing/ImageryStage';
import { AUDIENCE_GROWTH_DAYS } from '@/lib/audience/overview';
import { cn } from '@/lib/utils';

// AudienceOverview with audienceDemoProps(), sampled every 15 days.
const audienceAlt = `Audience growth over the last ${AUDIENCE_GROWTH_DAYS} days in Jovie.`;
// Catalog from /demo/showcase/released-catalog at 1440 and 390.
// Profile captured at 390px @2x on /demo/showcase/tim-white-profile?archetype=ivo
// (live release and the Get Alerts drawer). The three release pages are the
// real states of one link: MysteryReleasePage before the song is announced,
// UnreleasedReleaseHero while it counts down, ReleaseLandingPage once it's out.
function capture(name: string, alt: string, height = 1468, width = 780) {
  return { src: `/img/homepage-story/${name}-blue.webp`, width, height, alt };
}

export const HOMEPAGE_REAL_CAPTURES = {
  releases: capture(
    'release-catalog',
    'Ivo Lindqvist’s releases in Jovie.',
    1350,
    2160
  ),
  mobileReleases: capture(
    'release-catalog-phone',
    'Ivo Lindqvist’s releases in Jovie.',
    1688
  ),
  profile: capture(
    'profile-ivo',
    'Ivo Lindqvist’s public profile featuring Night Ferry.',
    1688
  ),
  signup: capture(
    'get-alerts',
    'Get Alerts by email from Ivo Lindqvist.',
    1688
  ),
  releasePage: capture(
    'night-ferry',
    'Listen to Night Ferry on the release page.'
  ),
  unannounced: capture(
    'unannounced',
    'A release page that hides the song and counts down to its reveal.'
  ),
  countdown: capture(
    'countdown',
    'The release page for Paper Satellites, counting down to January 5.'
  ),
  // The other two songs on the claim page's wheel.
  glassCoast: capture(
    'glass-coast',
    'Listen to Glass Coast on the release page.'
  ),
  paperSatellites: capture(
    'paper-satellites',
    'Listen to Paper Satellites on the release page.'
  ),
  audience: capture('audience', audienceAlt, 700, 2496),
  mobileAudience: capture('audience-phone', audienceAlt, 594, 700),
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
    ? { width: image.width, height: image.height, sizes }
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
      quality={85}
      unoptimized={capture === 'releases' || undefined}
      data-real-capture={capture}
      className={cn('hv3-capture', className)}
    />
  );
}
