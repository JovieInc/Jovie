/**
 * Tracks for Apple Music releases (JOV-18073).
 *
 * The Apple catalog import created releases with no tracks, so link discovery
 * had no ISRC to search ("Don't Let Go" stayed Apple-only although Spotify
 * and Deezer carry the recording). This adds the album's songs as release
 * tracks on the creator's recordings, reusing a recording already holding the
 * ISRC so its facts are never overwritten. Releases that already have tracks
 * are left alone.
 */

import 'server-only';

import { and, count, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { discogRecordings, discogReleaseTracks } from '@/lib/db/schema/content';
import { getAlbum } from '@/lib/dsp-enrichment/providers/apple-music';
import type {
  AppleMusicAlbum,
  AppleMusicTrack,
} from '@/lib/dsp-enrichment/types';
import {
  upsertProviderLink,
  upsertRecording,
  upsertReleaseTrack,
} from './queries';
import { generateUniqueSlug } from './slug';

const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

/** A song as MusicKit includes it when one album is fetched by id. */
type AppleAlbumSong = AppleMusicTrack & {
  attributes: AppleMusicTrack['attributes'] & {
    trackNumber?: number;
    discNumber?: number;
    contentRating?: string;
  };
};

type AppleAlbumWithSongs = AppleMusicAlbum & {
  relationships?: { tracks?: { data: AppleAlbumSong[] } };
};

function appleIsrc(song: AppleAlbumSong): string | null {
  const isrc = song.attributes.isrc?.trim().toUpperCase();
  return isrc && ISRC_PATTERN.test(isrc) ? isrc : null;
}

async function recordingForSong(
  dbConn: DbOrTransaction,
  creatorProfileId: string,
  song: AppleAlbumSong
): Promise<{ id: string; slug: string }> {
  const isrc = appleIsrc(song);
  if (isrc) {
    const [existing] = await dbConn
      .select({ id: discogRecordings.id, slug: discogRecordings.slug })
      .from(discogRecordings)
      .where(
        and(
          eq(discogRecordings.creatorProfileId, creatorProfileId),
          eq(discogRecordings.isrc, isrc)
        )
      )
      .limit(1);
    if (existing) return existing;
  }
  const title = song.attributes.name.trim();
  const slug = await generateUniqueSlug(creatorProfileId, title, 'track');
  const recording = await upsertRecording({
    creatorProfileId,
    title,
    slug,
    isrc,
    durationMs: song.attributes.durationInMillis ?? null,
    isExplicit: song.attributes.contentRating === 'explicit',
    sourceType: 'ingested',
    metadata: { appleMusicSongId: song.id },
  });
  return { id: recording.id, slug: recording.slug };
}

/** Add an Apple album's songs to a release that has no tracks yet. */
export async function importAppleAlbumTracks(
  dbConn: DbOrTransaction,
  creatorProfileId: string,
  releaseId: string,
  appleAlbumId: string
): Promise<number> {
  const [existing] = await dbConn
    .select({ tracks: count() })
    .from(discogReleaseTracks)
    .where(eq(discogReleaseTracks.releaseId, releaseId));
  if ((existing?.tracks ?? 0) > 0) return 0;

  const album = (await getAlbum(appleAlbumId)) as AppleAlbumWithSongs | null;
  const songs = (album?.relationships?.tracks?.data ?? []).filter(
    song => song.type === 'songs' && song.attributes?.name?.trim()
  );
  let imported = 0;
  for (const [index, song] of songs.entries()) {
    const recording = await recordingForSong(dbConn, creatorProfileId, song);
    const releaseTrack = await upsertReleaseTrack({
      releaseId,
      recordingId: recording.id,
      title: song.attributes.name.trim(),
      slug: recording.slug,
      trackNumber: song.attributes.trackNumber ?? index + 1,
      discNumber: song.attributes.discNumber ?? 1,
      isExplicit: song.attributes.contentRating === 'explicit',
      sourceType: 'ingested',
      metadata: { appleMusicSongId: song.id },
    });
    if (song.attributes.url) {
      await upsertProviderLink({
        releaseTrackId: releaseTrack.id,
        providerId: 'apple_music',
        url: song.attributes.url,
        externalId: null,
        sourceType: 'ingested',
        isPrimary: false,
        metadata: { providerExternalId: song.id, isrc: appleIsrc(song) },
      });
    }
    imported++;
  }
  return imported;
}
