import { and, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { artistDailySnapshots as artist } from './schema/artist-daily-snapshots';
import { trackDailySnapshots as track } from './schema/track-daily-snapshots';
import { youtubeVideos } from './schema/youtube-library';

export async function removeYouTubeData(
  tx: DbOrTransaction,
  profileId: string,
  channelIds: string[]
) {
  await tx
    .delete(artist)
    .where(
      and(
        eq(artist.creatorProfileId, profileId),
        eq(artist.source, 'youtube'),
        channelIds.length
          ? inArray(
              drizzleSql`coalesce(${artist.rawValues}->>'channelId', '')`,
              [...channelIds, '']
            )
          : undefined
      )
    );
  await tx
    .delete(track)
    .where(
      and(
        eq(track.creatorProfileId, profileId),
        eq(track.source, 'youtube_views')
      )
    );
  await tx
    .delete(youtubeVideos)
    .where(
      and(
        eq(youtubeVideos.creatorProfileId, profileId),
        channelIds.length
          ? inArray(youtubeVideos.channelId, channelIds)
          : eq(youtubeVideos.privacyStatus, 'public_staged')
      )
    );
}
