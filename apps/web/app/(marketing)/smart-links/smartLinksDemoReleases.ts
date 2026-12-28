import {
  DEMO_ARTIST_PUBLIC_HANDLE,
  DEMO_ARTIST_RELEASES,
} from '@/lib/demo-artist-releases';
import type { DemoPersonaRelease } from '@/lib/demo-personas';

export {
  SMART_LINKS_SERVICES,
  type SmartLinksServiceId,
  serviceName,
} from './smartLinksServices';

/**
 * The demo catalog releases /smart-links shows (JOV-17951). Titles, types,
 * dates and addresses all come from the demo artist's catalog, and every
 * address uses the reserved demo handle.
 */
function demoRelease(title: string): DemoPersonaRelease {
  const release = DEMO_ARTIST_RELEASES.find(entry => entry.title === title);
  if (!release) throw new Error(`Demo release missing: ${title}`);
  return release;
}

/** "jov.ie/artist/slow-weather" for a demo release, by its title. */
export function demoReleaseAddress(title: string): string {
  return `jov.ie/${DEMO_ARTIST_PUBLIC_HANDLE}/${demoRelease(title).slug}`;
}

const TYPE_LABEL: Partial<Record<DemoPersonaRelease['releaseType'], string>> = {
  single: 'Single',
  ep: 'EP',
  album: 'Album',
};

export interface SmartLinksCatalogRelease {
  readonly title: string;
  readonly art: string;
  readonly address: string;
  /** Such as "Album, 2026". */
  readonly details: string;
}

function catalogRelease(title: string): SmartLinksCatalogRelease {
  const release = demoRelease(title);
  return {
    title: release.title,
    art: release.artworkUrl,
    address: demoReleaseAddress(title),
    details: `${TYPE_LABEL[release.releaseType] ?? 'Single'}, ${release.releaseDate.slice(0, 4)}`,
  };
}

/** The lead release in the hero's phone, where the visit starts. */
export const SMART_LINKS_LEAD_ADDRESS = demoReleaseAddress('Slow Weather');

/** The release that is coming out, shown before and on release day. */
export const SMART_LINKS_UPCOMING = catalogRelease('Paper Satellites');

const MINUTE_MS = 60_000;

/**
 * Time left to the upcoming release when the page is rendered, from the
 * catalog's counted date. The page is static, so the picture of the
 * countdown holds this value; it is never a date in the past.
 */
function timeLeftUntil(date: string, now = Date.now()) {
  const minutes = Math.max(
    0,
    Math.floor((Date.parse(`${date}T00:00:00Z`) - now) / MINUTE_MS)
  );
  return {
    days: Math.floor(minutes / 1440),
    hours: Math.floor((minutes % 1440) / 60),
    minutes: minutes % 60,
  };
}

export const SMART_LINKS_UPCOMING_TIME_LEFT = timeLeftUntil(
  demoRelease('Paper Satellites').releaseDate
);

/** The first link a fan opens, and the later one that skips the page. */
export const SMART_LINKS_FIRST_LINK = catalogRelease('Night Ferry');
export const SMART_LINKS_LATER_LINK = catalogRelease('Slow Weather');

/** The released catalog, newest first, each with its own link. */
export const SMART_LINKS_CATALOG = [
  catalogRelease('Night Ferry'),
  catalogRelease('Slow Weather'),
  catalogRelease('Glass Coast'),
  catalogRelease('First Frost'),
] as const;

/**
 * The lead release's own cover, baked far out of focus for the closing
 * (scripts/demo-artists/render-hero-backdrops.py); never blurred in CSS.
 */
export const SMART_LINKS_CLOSING_COVER = SMART_LINKS_LATER_LINK.art.replace(
  /\/([^/]+)$/,
  (_, file: string) => `/backdrops/${file}`
);
