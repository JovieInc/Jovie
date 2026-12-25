import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import {
  AUDIENCE_GROWTH_DAYS,
  summarizeAudience,
} from '@/lib/audience/overview';
import { appUserIdFilter } from '@/lib/auth/app-user-id';
import { withDbSessionTx } from '@/lib/auth/session';
import { CACHE_TAGS, CACHE_TTL, createAudienceDataTag } from '@/lib/cache/tags';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { readWithAudienceColumns } from './audience-columns';
import { type AudienceView, buildSegmentFilter } from './audience-data';

// Group older visits into a single opening bucket per type. All counts and
// daily points come from one snapshot, including the first day in full.
export async function getAudienceOverviewData({
  userId,
  profileId,
  nowMs,
  view,
  segments,
}: {
  userId: string;
  profileId: string;
  nowMs: number;
  view: AudienceView;
  segments: string[];
}) {
  const today = new Date(nowMs);
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(
    today.getTime() - (AUDIENCE_GROWTH_DAYS - 1) * 86400000
  );
  const buckets = await unstable_cache(
    () =>
      readWithAudienceColumns(columns =>
        withDbSessionTx(
          async (tx, appUserId) => {
            const day = drizzleSql<
              string | null
            >`case when ${audienceMembers.firstSeenAt} >= ${start.toISOString()} then to_char(${audienceMembers.firstSeenAt} at time zone 'UTC','YYYY-MM-DD') end`;
            return tx
              .select({
                type: audienceMembers.type,
                day,
                count: drizzleSql<number>`count(*)`.mapWith(Number),
              })
              .from(audienceMembers)
              .innerJoin(
                creatorProfiles,
                eq(audienceMembers.creatorProfileId, creatorProfiles.id)
              )
              .innerJoin(users, eq(creatorProfiles.userId, users.id))
              .where(
                and(
                  appUserId ? appUserIdFilter(appUserId) : undefined,
                  eq(audienceMembers.creatorProfileId, profileId),
                  buildSegmentFilter(segments, columns)
                )
              )
              .groupBy(audienceMembers.type, drizzleSql`2`);
          },
          { clerkUserId: userId }
        )
      ),
    [
      'audience-growth-v2',
      userId,
      profileId,
      today.toISOString(),
      segments.join(','),
    ],
    {
      revalidate: CACHE_TTL.MEDIUM,
      tags: [CACHE_TAGS.AUDIENCE_DATA, createAudienceDataTag(profileId)],
    }
  )();
  return summarizeAudience(buckets, view, nowMs);
}
