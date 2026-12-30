import { and, sql as drizzleSql, eq, type SQL } from 'drizzle-orm';
import { youtubeVideos } from '@/lib/db/schema/youtube-library';

export const STAGED_PUBLIC_UPLOAD = 'public_staged';

export function notStagedUpload() {
  return drizzleSql`${youtubeVideos.privacyStatus} IS DISTINCT FROM ${STAGED_PUBLIC_UPLOAD}`;
}

/** An artist's videos that a screen may read: never the staged imports. */
export function shownVideos(creatorProfileId: string, ...more: SQL[]) {
  return and(
    eq(youtubeVideos.creatorProfileId, creatorProfileId),
    notStagedUpload(),
    ...more
  );
}
