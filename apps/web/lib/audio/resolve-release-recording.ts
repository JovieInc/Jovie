import { and, sql as drizzleSql, eq, or } from 'drizzle-orm';
import { parseAudioSnippet } from '@/lib/audio/snippet';
import { db } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
} from '@/lib/db/schema/content';

export type ReleasePrimaryRecording = {
  readonly recordingId: string;
  readonly previewUrl: string | null;
  readonly audioUrl: string | null;
  readonly durationMs: number | null;
  readonly metadata: Record<string, unknown>;
};

export function listReleaseRecordings(
  releaseId: string,
  creatorProfileId: string,
  previewUrl?: string
) {
  return db
    .select({
      recordingId: discogRecordings.id,
      title: discogReleaseTracks.title,
      previewUrl: discogRecordings.previewUrl,
      audioUrl: discogRecordings.audioUrl,
      durationMs: discogRecordings.durationMs,
      metadata: discogRecordings.metadata,
    })
    .from(discogReleases)
    .innerJoin(
      discogReleaseTracks,
      eq(discogReleaseTracks.releaseId, discogReleases.id)
    )
    .innerJoin(
      discogRecordings,
      eq(discogRecordings.id, discogReleaseTracks.recordingId)
    )
    .where(
      and(
        eq(discogReleases.id, releaseId),
        eq(discogReleases.creatorProfileId, creatorProfileId),
        eq(discogRecordings.creatorProfileId, creatorProfileId),
        previewUrl
          ? or(
              eq(discogRecordings.previewUrl, previewUrl),
              eq(discogRecordings.audioUrl, previewUrl)
            )
          : undefined
      )
    );
}

export async function resolvePrimaryRecordingForRelease(
  releaseId: string,
  creatorProfileId: string,
  previewUrl?: string
): Promise<ReleasePrimaryRecording | null> {
  const [row] = await listReleaseRecordings(
    releaseId,
    creatorProfileId,
    previewUrl
  )
    // The release player uses the first available preview in track order.
    .orderBy(
      drizzleSql`NULLIF(BTRIM(${discogRecordings.previewUrl}), '') IS NULL`,
      discogReleaseTracks.discNumber,
      discogReleaseTracks.trackNumber
    )
    .limit(1);

  if (!row) return null;

  return {
    recordingId: row.recordingId,
    previewUrl: row.previewUrl,
    audioUrl: row.audioUrl,
    durationMs: row.durationMs,
    metadata: row.metadata ?? {},
  };
}

export function getSnippetFromRecording(
  recording: ReleasePrimaryRecording
): ReturnType<typeof parseAudioSnippet> {
  return parseAudioSnippet(recording.metadata);
}
