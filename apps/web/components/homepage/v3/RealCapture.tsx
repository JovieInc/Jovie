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
 * Only captures whose content is true are listed: one release on both hero
 * screens (The Deep End in the releases workspace and on its release page),
 * its streaming links, and Tim's live profile. Tim's photo is the one face
 * approved for `/` (approved-people registry); the hero crop keeps the
 * workspace sidebar photo and the row thumbnails out of frame.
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
  releasesWorkspace: capture(
    'dashboard-releases-sidebar-desktop',
    'Jovie on desktop: The Deep End open in the releases workspace, with its link for each streaming service.'
  ),
  releasePage: capture(
    'release-presave-mobile',
    'The release page for The Deep End on a phone, with every place to listen.'
  ),
  releaseLinks: capture(
    'dashboard-release-sidebar-platforms-desktop',
    'A release in Jovie with a link for each streaming service it is on.'
  ),
  profile: capture(
    'tim-white-profile-live-mobile',
    'Tim White’s Jovie profile on a phone: jov.ie/tim, Get Updates, and his featured release.'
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
