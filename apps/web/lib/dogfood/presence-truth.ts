/**
 * Presence rows on the dogfood account (JOV-7140). Read only. The daily
 * dogfood-truth probe runs each live Presence row of the design partner
 * through the same display helpers the Presence page uses and reports any
 * row that would show no name, a route word as its handle, no brand icon,
 * or a provider name that is not the artist's (a likely wrong match).
 */
import 'server-only';

import { and, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import { profileSurfaces } from '@/lib/db/schema/profile-surfaces';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getDspDisplayName } from '@/lib/dsp-registry';
import {
  findSurfaceDspMatch,
  getPresenceHandle,
  getPresencePlatformLabel,
  getPresenceRowTitle,
} from '@/lib/profile-surfaces/presence-identity';
import {
  normalizeSocialIconKey,
  PLATFORMS_WITHOUT_PUBLISHED_GLYPH,
  SOCIAL_ICON_DATA,
} from '@/lib/social-icons/icon-data';
import type { AccountTruthFinding } from './account-truth';

export interface PresenceTruthRow {
  readonly platform: string;
  readonly kind: string;
  /** What the page shows as the row's name before the title rules. */
  readonly label: string;
  readonly handle: string | null;
  readonly url: string;
  /** The provider's own artist name, when a confirmed match has one. */
  readonly providerName: string | null;
}

const ROUTE_WORDS = new Set(['artist', 'artists', 'profile', 'user']);

const normalizeName = (name: string) =>
  name
    .normalize('NFKD')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** Findings for rows as the Presence page would render them. */
export function presenceRowFindings(
  rows: readonly PresenceTruthRow[],
  artistName: string
): AccountTruthFinding[] {
  const nameless: string[] = [];
  const routeHandles: string[] = [];
  const iconless: string[] = [];
  const otherNames: { platform: string; name: string }[] = [];
  const artist = normalizeName(artistName);
  for (const row of rows) {
    const title = getPresenceRowTitle(row, artistName).trim();
    if (!title || title === getPresencePlatformLabel(row)) {
      nameless.push(row.platform);
    }
    const handle = getPresenceHandle(row);
    if (handle && ROUTE_WORDS.has(handle.replace(/^@/, '').toLowerCase())) {
      routeHandles.push(row.platform);
    }
    const iconKey = normalizeSocialIconKey(row.platform);
    if (
      !SOCIAL_ICON_DATA[iconKey] &&
      !PLATFORMS_WITHOUT_PUBLISHED_GLYPH.has(iconKey) &&
      !iconless.includes(row.platform)
    ) {
      iconless.push(row.platform);
    }
    if (
      row.kind === 'dsp' &&
      row.providerName &&
      artist &&
      normalizeName(row.providerName) !== artist
    ) {
      otherNames.push({ platform: row.platform, name: row.providerName });
    }
  }
  const findings: AccountTruthFinding[] = [];
  if (nameless.length > 0) {
    findings.push({
      key: 'dogfood-presence-nameless',
      title: 'Presence rows show no artist name',
      detail: 'These rows show only the platform name as their title.',
      evidence: { platforms: nameless },
    });
  }
  if (routeHandles.length > 0) {
    findings.push({
      key: 'dogfood-presence-route-handle',
      title: 'Presence rows show a route word as the handle',
      detail: 'A handle like "@artist" came from a URL path, not a username.',
      evidence: { platforms: routeHandles },
    });
  }
  if (iconless.length > 0) {
    findings.push({
      key: 'dogfood-presence-icon-missing',
      title: 'Presence rows have no brand icon',
      detail:
        'These platforms have a published logo but fall back to a monogram.',
      evidence: { platforms: iconless },
    });
  }
  if (otherNames.length > 0) {
    findings.push({
      key: 'dogfood-presence-name-mismatch',
      title: 'Presence matches carry another artist name',
      detail:
        "The provider's artist name differs from the profile's, so the match may be someone else.",
      evidence: { matches: otherNames },
    });
  }
  return findings;
}

/** Loads the live Presence rows for one profile and adds their findings. */
export async function checkPresenceRows(
  creatorProfileId: string,
  findings: AccountTruthFinding[]
): Promise<void> {
  const [profiles, surfaces, matches] = await Promise.all([
    db
      .select({ displayName: creatorProfiles.displayName })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, creatorProfileId))
      .limit(1),
    db
      .select({
        kind: profileSurfaces.kind,
        platform: profileSurfaces.platform,
        displayName: profileSurfaces.displayName,
        handle: profileSurfaces.handle,
        url: profileSurfaces.url,
        externalId: profileSurfaces.externalId,
      })
      .from(profileSurfaces)
      .where(
        and(
          eq(profileSurfaces.creatorProfileId, creatorProfileId),
          drizzleSql`${profileSurfaces.retiredAt} IS NULL`
        )
      ),
    db
      .select({
        providerId: dspArtistMatches.providerId,
        externalArtistId: dspArtistMatches.externalArtistId,
        externalArtistUrl: dspArtistMatches.externalArtistUrl,
        externalArtistName: dspArtistMatches.externalArtistName,
      })
      .from(dspArtistMatches)
      .where(
        and(
          eq(dspArtistMatches.creatorProfileId, creatorProfileId),
          inArray(dspArtistMatches.status, ['confirmed', 'auto_confirmed'])
        )
      ),
  ]);
  const artistName = profiles[0]?.displayName ?? '';
  const rows = surfaces.map(surface => {
    const match = findSurfaceDspMatch(surface, matches);
    return {
      platform: surface.platform,
      kind: surface.kind,
      // Same order as the Presence page's row label.
      label:
        match?.externalArtistName ||
        surface.displayName ||
        getDspDisplayName(surface.platform) ||
        surface.platform,
      handle: surface.handle === surface.displayName ? null : surface.handle,
      url: surface.url,
      providerName: match?.externalArtistName ?? null,
    };
  });
  findings.push(...presenceRowFindings(rows, artistName));
}
