import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import {
  AUDIENCE_GROWTH_DAYS,
  summarizeAudience,
} from '@/lib/audience/overview';
import { appUserIdFilter } from '@/lib/auth/app-user-id';
import { withDbSessionTx } from '@/lib/auth/session';
import { CACHE_TAGS, CACHE_TTL, createAudienceDataTag } from '@/lib/cache/tags';
import { countedAudience } from '@/lib/db/queries/counted-audience';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { readWithAudienceColumns } from './audience-columns';
import {
  type AudienceMemberColumnAvailability,
  type AudienceView,
  buildSegmentFilter,
} from './audience-data';

// Group older visits into a single opening bucket per type. All counts and
// daily points come from one snapshot, including the first day in full.
const MS_PER_DAY = 86_400_000;

async function fetchBuckets(
  userId: string,
  profileId: string,
  nowMs: number,
  segments: string[],
  columns: AudienceMemberColumnAvailability
) {
  const growthSince = new Date(nowMs - (AUDIENCE_GROWTH_DAYS - 1) * MS_PER_DAY);
  growthSince.setUTCHours(0, 0, 0, 0);

  return withDbSessionTx(
    async (tx, appUserId) => {
      const ownership = appUserId
        ? appUserIdFilter(appUserId)
        : drizzleSql<boolean>`true`;
      const scope = and(
        ownership,
        eq(audienceMembers.creatorProfileId, profileId),
        countedAudience(),
        buildSegmentFilter(segments, columns)
      );
      const dayExpr = drizzleSql<
        string | null
      >`case when ${audienceMembers.firstSeenAt} >= ${growthSince.toISOString()} then to_char(${audienceMembers.firstSeenAt} at time zone 'UTC', 'YYYY-MM-DD') end`;
      return tx
        .select({
          type: audienceMembers.type,
          day: dayExpr,
          count: drizzleSql<number>`count(*)`.mapWith(Number),
        })
        .from(audienceMembers)
        .innerJoin(
          creatorProfiles,
          eq(audienceMembers.creatorProfileId, creatorProfiles.id)
        )
        .innerJoin(users, eq(creatorProfiles.userId, users.id))
        .where(scope)
        .groupBy(audienceMembers.type, drizzleSql`2`);
    },
    { clerkUserId: userId }
  );
}

export async function getAudienceOverviewData(params: {
  readonly userId: string;
  readonly profileId: string;
  readonly nowMs: number;
  readonly view: AudienceView;
  readonly segments: string[];
}) {
  const { userId, profileId, nowMs } = params;
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  const segmentKey = params.segments.join(',');
  const buckets = await unstable_cache(
    () =>
      readWithAudienceColumns(columns =>
        fetchBuckets(userId, profileId, nowMs, params.segments, columns)
      ),
    ['audience-growth-v2', userId, profileId, dayKey, segmentKey],
    {
      revalidate: CACHE_TTL.MEDIUM,
      tags: [CACHE_TAGS.AUDIENCE_DATA, createAudienceDataTag(profileId)],
    }
  )();
  return summarizeAudience(buckets, params.view, nowMs);
}
