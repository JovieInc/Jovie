import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { extractWikidataQid } from '@/lib/artist-snapshots/wikipedia';
import type { DbOrTransaction } from '@/lib/db';
import { discogReleases, discogReleaseTracks } from '@/lib/db/schema/content';
import { socialLinks } from '@/lib/db/schema/links';
import { matchedArtistDestinations } from '@/lib/discography/unclaimed-artist-enrichment';
import { serverFetch } from '@/lib/http/server-fetch';
import { extractSpotifyArtistId } from '@/lib/spotify/artist-id';
import { logger } from '@/lib/utils/logger';
import { detectPlatformByHost } from '@/lib/utils/platform-detection';
import type { LocalTrackData } from '../matching';
import type { MusicBrainzArtist, MusicBrainzRecording } from '../types';

function activeRelations(artist: MusicBrainzArtist) {
  return (artist.relations ?? []).filter(rel => !rel.ended && !rel.end);
}

export function matchesSpotifyArtist(
  artist: MusicBrainzArtist,
  spotifyId: string
) {
  const ids = new Set(
    activeRelations(artist)
      .map(rel => extractSpotifyArtistId(rel.url?.resource ?? ''))
      .filter(Boolean)
  );
  return ids.size === 1 && ids.has(spotifyId);
}

export async function matchingReleaseBarcodes(
  tx: DbOrTransaction,
  profileId: string,
  tracks: LocalTrackData[],
  recordings: Map<string, MusicBrainzRecording>,
  artists: Map<string, MusicBrainzArtist>,
  spotifyId: string
) {
  const matches = new Map<string, { artistId: string; upc: string }>();
  const eligible = [...artists.values()].filter(a =>
    matchesSpotifyArtist(a, spotifyId)
  );
  if (eligible.length !== 1) return matches;
  const artistId = eligible[0].id;
  const byRecording = new Map<string, Set<string>>();
  for (const track of tracks) {
    const recording = recordings.get(track.isrc?.toUpperCase() ?? '');
    if (recording?.['artist-credit']?.[0]?.artist.id !== artistId) continue;
    for (const { barcode } of recording.releases ?? []) {
      if (!barcode || !/^\d{12,14}$/.test(barcode)) continue;
      const codes = byRecording.get(track.id) ?? new Set<string>();
      codes.add(barcode);
      byRecording.set(track.id, codes);
    }
  }
  if (!byRecording.size) return matches;
  const releases = await tx
    .select({
      recordingId: discogReleaseTracks.recordingId,
      upc: discogReleases.upc,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleases.id, discogReleaseTracks.releaseId)
    )
    .where(
      and(
        eq(discogReleases.creatorProfileId, profileId),
        inArray(discogReleaseTracks.recordingId, [...byRecording.keys()])
      )
    );
  for (const { recordingId, upc } of releases) {
    if (upc && byRecording.get(recordingId)?.has(upc)) {
      matches.set(upc, { artistId, upc });
    }
  }
  return matches;
}

const statements = z.record(
  z.string(),
  z.array(
    z.object({
      rank: z.string(),
      qualifiers: z.record(z.string(), z.unknown()).optional(),
      mainsnak: z.object({
        datavalue: z.object({ value: z.unknown() }).optional(),
      }),
    })
  )
);

async function wikidataLinks(artist: MusicBrainzArtist, spotifyId: string) {
  const relations = activeRelations(artist).filter(r => r.type === 'wikidata');
  const qid = extractWikidataQid(relations);
  if (!qid || relations.length !== 1) return [];
  const response = await serverFetch(
    `https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`,
    {
      timeoutMs: 5000,
      context: 'MusicBrainz artist account agreement',
      headers: { 'User-Agent': 'JovieArtistLinks/1.0 (https://jov.ie)' },
    }
  );
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Wikidata answered ' + response.status);
  const entity = (await response.json())?.entities?.[qid];
  if (entity?.id !== qid) return [];
  const claims = statements.parse(entity.claims);
  const values = (property: string) =>
    (claims[property] ?? [])
      .filter(s => s.rank !== 'deprecated' && !s.qualifiers?.P582)
      .map(s => s.mainsnak.datavalue?.value)
      .filter((value): value is string => typeof value === 'string');
  const mbids = values('P434');
  const spotifyIds = values('P1902');
  if (
    mbids.some(id => id !== artist.id) ||
    spotifyIds.some(id => id !== spotifyId)
  ) {
    return null;
  }
  if (!mbids.length && !spotifyIds.length) return [];
  return [
    ...values('P2397').map(id => `https://www.youtube.com/channel/${id}`),
    ...values('P3040').map(id => `https://soundcloud.com/${id}`),
    ...values('P2003').map(id => `https://www.instagram.com/${id}`),
    ...values('P2002').map(id => `https://x.com/${id}`),
    ...values('P856'),
  ];
}

export async function discoverArtistLinks(
  tx: DbOrTransaction,
  profileId: string,
  artist: MusicBrainzArtist,
  spotifyId: string,
  // A caller that can run again later asks for the outage instead of a guess.
  throwOnOutage = false
) {
  if (!matchesSpotifyArtist(artist, spotifyId)) return [];
  const candidates = matchedArtistDestinations(artist, []);
  if (!candidates.length) return [];
  const urls = await wikidataLinks(artist, spotifyId).catch(error => {
    if (throwOnOutage) throw error;
    logger.warn('Wikidata agreement unavailable', { mbid: artist.id });
    return [];
  });
  if (!urls) return [];
  const existing = await tx
    .select({ platform: socialLinks.platform, url: socialLinks.url })
    .from(socialLinks)
    .where(eq(socialLinks.creatorProfileId, profileId));
  const occupied = new Set(
    existing
      .flatMap(link => [link.platform, detectPlatformByHost(link.url)?.id])
      .map(platform => (platform === 'twitter' ? 'x' : platform))
  );
  return matchedArtistDestinations(artist, urls).filter(
    d => !occupied.has(d.platform)
  );
}
