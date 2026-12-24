/**
 * The tracks link discovery searches for one release (JOV-18073).
 *
 * Imports write release tracks on recordings; the legacy `discog_tracks`
 * table stopped receiving rows in July 2026, so reading it alone left every
 * newer release with "No tracks found" and no discovered links. Release
 * tracks win; legacy rows are read only for a release that has none.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogRecordings, discogReleaseTracks } from '@/lib/db/schema/content';
import {
  getTracksForRelease,
  updateRecordingLyrics,
  updateTrackLyrics,
} from './queries';

export interface DiscoveryTrack {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly title: string;
  readonly isrc: string | null;
  /** Where lyrics are stored: the recording, or the legacy track row. */
  readonly lyricsTarget:
    | { readonly kind: 'recording'; readonly recordingId: string }
    | { readonly kind: 'legacy_track'; readonly trackId: string };
}

export async function getDiscoveryTracksForRelease(
  releaseId: string
): Promise<DiscoveryTrack[]> {
  const releaseTracks = await db
    .select({
      id: discogReleaseTracks.id,
      recordingId: discogRecordings.id,
      creatorProfileId: discogRecordings.creatorProfileId,
      title: discogReleaseTracks.title,
      isrc: discogRecordings.isrc,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogRecordings,
      eq(discogReleaseTracks.recordingId, discogRecordings.id)
    )
    .where(eq(discogReleaseTracks.releaseId, releaseId))
    .orderBy(discogReleaseTracks.discNumber, discogReleaseTracks.trackNumber);
  if (releaseTracks.length > 0) {
    return releaseTracks.map(track => ({
      id: track.id,
      creatorProfileId: track.creatorProfileId,
      title: track.title,
      isrc: track.isrc,
      lyricsTarget: { kind: 'recording', recordingId: track.recordingId },
    }));
  }
  const legacyTracks = await getTracksForRelease(releaseId);
  return legacyTracks.map(track => ({
    id: track.id,
    creatorProfileId: track.creatorProfileId,
    title: track.title,
    isrc: track.isrc,
    lyricsTarget: { kind: 'legacy_track', trackId: track.id },
  }));
}

export async function saveDiscoveryTrackLyrics(
  track: DiscoveryTrack,
  lyrics: string
): Promise<void> {
  if (track.lyricsTarget.kind === 'recording') {
    await updateRecordingLyrics(track.lyricsTarget.recordingId, lyrics);
    return;
  }
  await updateTrackLyrics(track.lyricsTarget.trackId, lyrics);
}
