import { ImageryStage } from '@/components/marketing/ImageryStage';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { getMarketingExportImage } from '@/lib/screenshots/registry';
import { cn } from '@/lib/utils';

const chart = getProductShot('notifications-audience');
const mobileChart = chart.mobile;
if (!mobileChart) throw new Error('Missing mobile audience capture');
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

// Captured at 390px @2x on /demo/showcase/tim-white-profile?archetype=ivo
// (release=live and mode=subscribe) and ReleaseLandingPage with Ivo’s
// Night Ferry, Glass Coast and Paper Satellites and the demo provider wheel.
function phone(name: string, alt: string, height = 1412) {
  return { src: `/img/homepage-story/${name}.webp`, width: 780, height, alt };
}

export const HOMEPAGE_REAL_CAPTURES = {
  releases: capture(
    'release-catalog-desktop',
    'Ivo Lindqvist’s releases in Jovie.'
  ),
  mobileReleases: capture(
    'release-catalog-mobile',
    'Ivo Lindqvist’s releases in Jovie.'
  ),
  profile: phone(
    'profile',
    'Ivo Lindqvist’s public profile featuring Night Ferry.',
    1688
  ),
  signup: phone('signup', 'Get Updates by email from Ivo Lindqvist.', 1688),
  releasePage: phone(
    'night-ferry',
    'Listen to Night Ferry on the release page.'
  ),
  glassCoast: phone(
    'glass-coast',
    'Listen to Glass Coast on the release page.'
  ),
  paperSatellites: phone(
    'paper-satellites',
    'Listen to Paper Satellites on the release page.'
  ),
  audience: { ...chart, src: chart.webp },
  mobileAudience: { ...mobileChart, src: mobileChart.webp, alt: chart.alt },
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
      data-real-capture={capture}
      className={cn('hv3-capture', className)}
    />
  );
}
