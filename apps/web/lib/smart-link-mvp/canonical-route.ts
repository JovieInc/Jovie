import { PROVIDER_CONFIG } from '@/lib/discography/config';
import { determineReleasePhase } from '@/lib/discography/release-phase';
import type { ProviderKey } from '@/lib/discography/types';
import { isVideoProviderKey } from '@/lib/discography/video-providers';
import type { LinkProvider } from './contract';
import type { CanonicalRelease } from './types';

/** Most public page reads one canonical lookup may make before falling back. */
export const MAX_ROUTE_CHECKS = 8;

/** A public release page path: `/{username}/{slug}` or a nested track page. */
export interface PublicRoute {
  readonly username: string;
  readonly slug: string;
  readonly trackSlug: string | null;
}

/** What the public page reader serves on one route, reduced to identity. */
export interface PublicRouteRead {
  readonly type: 'release' | 'track';
  /** Release id for a release page, recording id for a track page. */
  readonly id: string;
  readonly releaseId: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly artworkUrl: string | null;
  readonly releaseDate: Date | null;
  readonly releaseTimeZone?: string;
  readonly revealDate?: Date | null;
  readonly providerLinks: readonly {
    readonly providerId: string;
    readonly url: string;
  }[];
}

/** The release or recording a canonical route must serve. */
export type CanonicalTarget =
  | { readonly kind: 'release'; readonly releaseId: string }
  | {
      readonly kind: 'recording';
      readonly recordingId: string;
      readonly releaseId: string;
    };

export interface RouteCandidate {
  readonly route: PublicRoute;
  readonly target: CanonicalTarget;
}

export type PublicRouteReader = (
  route: PublicRoute
) => Promise<PublicRouteRead | null>;

/** One release a recording appears on, for canonical route candidates. */
export interface RecordingAppearance {
  readonly recordingId: string;
  readonly username: string;
  readonly releaseId: string;
  readonly releaseSlug: string;
  readonly trackSlug: string;
  readonly totalTracks: number;
  readonly releaseDate: Date | null;
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Listening destinations the public page renders as service buttons. */
export function playableProviders(read: PublicRouteRead): LinkProvider[] {
  const byProvider = new Map<string, LinkProvider>();
  for (const link of read.providerLinks) {
    const config = PROVIDER_CONFIG[link.providerId as ProviderKey];
    if (
      !config ||
      isVideoProviderKey(link.providerId) ||
      !isHttpUrl(link.url) ||
      byProvider.has(link.providerId)
    ) {
      continue;
    }
    byProvider.set(link.providerId, {
      key: link.providerId,
      label: config.label,
      url: link.url,
    });
  }
  return [...byProvider.values()];
}

/**
 * True only when the page reader serves exactly the target, released, with at
 * least one playable provider. HTTP 200 for another edition is not a match.
 */
export function servesTarget(
  read: PublicRouteRead | null,
  target: CanonicalTarget,
  now: Date = new Date()
): read is PublicRouteRead {
  if (!read) return false;
  const sameIdentity =
    target.kind === 'release'
      ? read.type === 'release' && read.id === target.releaseId
      : read.type === 'track' &&
        read.id === target.recordingId &&
        read.releaseId === target.releaseId;
  if (!sameIdentity) return false;
  if (
    determineReleasePhase(
      read.releaseDate,
      read.revealDate,
      now,
      read.releaseTimeZone
    ) !== 'released'
  ) {
    return false;
  }
  return playableProviders(read).length > 0;
}

function compareAppearances(
  a: RecordingAppearance,
  b: RecordingAppearance
): number {
  if (a.totalTracks !== b.totalTracks) return a.totalTracks - b.totalTracks;
  const aDate = a.releaseDate?.getTime() ?? Number.POSITIVE_INFINITY;
  const bDate = b.releaseDate?.getTime() ?? Number.POSITIVE_INFINITY;
  if (aDate !== bDate) return aDate < bDate ? -1 : 1;
  if (a.releaseId !== b.releaseId) return a.releaseId < b.releaseId ? -1 : 1;
  return 0;
}

/**
 * Candidate pages for recordings, in a fixed order: per recording (in the
 * order given), its single's release page, then each release's nested track
 * page, smallest and earliest release first. The bare recording slug is never
 * a candidate: the reader resolves it to whichever edge it likes, or to a
 * same-slug release of another edition.
 */
export function recordingRoutes(
  recordingIds: readonly string[],
  appearances: readonly RecordingAppearance[]
): RouteCandidate[] {
  return recordingIds.flatMap(recordingId =>
    appearances
      .filter(row => row.recordingId === recordingId)
      .sort(compareAppearances)
      .flatMap(row => {
        const track: RouteCandidate = {
          route: {
            username: row.username,
            slug: row.releaseSlug,
            trackSlug: row.trackSlug,
          },
          target: {
            kind: 'recording',
            recordingId: row.recordingId,
            releaseId: row.releaseId,
          },
        };
        if (row.totalTracks > 1) return [track];
        const single: RouteCandidate = {
          route: {
            username: row.username,
            slug: row.releaseSlug,
            trackSlug: null,
          },
          target: { kind: 'release', releaseId: row.releaseId },
        };
        return [single, track];
      })
  );
}

export function routePath(route: PublicRoute): string {
  const base = `/${route.username}/${route.slug}`;
  return route.trackSlug === null ? base : `${base}/${route.trackSlug}`;
}

/**
 * The first candidate the public reader serves as that exact release or
 * recording with a playable provider, or null. Providers and titles come from
 * what the page shows, so the outbound destination is the page's own.
 */
export async function firstServedCanonical(
  candidates: readonly RouteCandidate[],
  reader: PublicRouteReader,
  baseUrl: string,
  now: Date = new Date()
): Promise<CanonicalRelease | null> {
  const seen = new Set<string>();
  let checks = 0;
  for (const candidate of candidates) {
    const path = routePath(candidate.route);
    if (seen.has(path)) continue;
    seen.add(path);
    if (checks >= MAX_ROUTE_CHECKS) break;
    checks += 1;
    const read = await reader(candidate.route);
    if (!servesTarget(read, candidate.target, now)) continue;
    return {
      pageUrl: new URL(path, baseUrl).toString(),
      title: read.title,
      artist: read.artist,
      artworkUrl: read.artworkUrl,
      providers: playableProviders(read),
    };
  }
  return null;
}
