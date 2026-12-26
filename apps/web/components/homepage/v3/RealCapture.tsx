import { ImageryStage } from '@/components/marketing/ImageryStage';
import { getMarketingExportImage } from '@/lib/screenshots/registry';
import { cn } from '@/lib/utils';

/**
 * Real captures of the app for the homepage (Tim, 2026-11-29: "lets make sure
 * the maketing pages has truthful screenshots please. the one yo showed me has
 * a mde up interface"). Each image resolves from the screenshot catalog
 * (`lib/screenshots/registry.ts`, `getMarketingExportImage`): the real app, captured by the
 * screenshot workflow on main, on Tim's own account and releases. No drawn
 * replica of the product appears on `/`.
 *
 * The hero uses the release catalog and the shared demo creator's profile,
 * both captured from the real app on main (JOV-17979). Later chapters keep
 * Tim's catalog, his release page, and the template profile (jov.ie/you),
 * which keeps every face off those frames.
 */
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
  catalog: capture(
    'release-catalog-desktop',
    'Jovie on a computer: the release catalog.'
  ),
  profileRelease: capture(
    'demo-artist-profile-release-mobile',
    'Jovie on a phone: the demo creator’s profile, with a release out now.'
  ),
  releases: capture(
    'dashboard-releases-desktop',
    'Jovie on desktop: Tim White’s releases, each live everywhere it streams.'
  ),
  releasePage: capture(
    'release-presave-mobile',
    'The release page for The Deep End on a phone, with every place to listen.'
  ),
  profile: capture(
    'template-profile-live-mobile',
    'A Jovie profile on a phone: your name at jov.ie/you, Get Updates, and your latest release.'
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
      quality={85}
      data-real-capture={capture}
      className={cn('hv3-capture', className)}
    />
  );
}
