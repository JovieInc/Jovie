// Plain data module (not a client module), so the server-rendered landing
// page and the client demo read the same array. Exporting it from the client demo hands
// server components a client reference instead of the data.
import {
  HOMEPAGE_PROFILE_PREVIEW_ARTIST,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
} from '@/features/home/homepage-profile-preview-fixture';

const SMART_LINKS_LIVE_EXAMPLE_PATH_PREFIX = `/${HOMEPAGE_PROFILE_PREVIEW_ARTIST.handle}/`;

const liveExampleHref = (slug: string) =>
  `${SMART_LINKS_LIVE_EXAMPLE_PATH_PREFIX}${slug}?noredirect=1`;

/** Tim White's real catalog, from the canonical profile fixture. */
const RELEASE_SOURCES = [
  HOMEPAGE_PROFILE_PREVIEW_RELEASES.live,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES.presave,
] as const;

/**
 * The selectable releases on the /smart-links hero. Take Me Over leads (Pen
 * frame q6Wjal). Every title must be in MARKETING_SAFE_RELEASE_TITLES
 * (enforced by SmartLinksLanding.test.tsx).
 */
export const SMART_LINKS_DEMO_RELEASES = RELEASE_SOURCES.map(release => ({
  title: release.title,
  art: release.artworkUrl,
  href: liveExampleHref(release.slug),
}));

/** The hero's "Open the live example" link: the release the demo leads with. */
export const SMART_LINKS_LIVE_EXAMPLE_HREF = liveExampleHref(
  RELEASE_SOURCES[0].slug
);
