import { and, sql as drizzleSql, eq, gte, ne } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import {
  AUDIENCE_GROWTH_DAYS,
  AUDIENCE_OVERVIEW_PEOPLE_LIMIT,
  AUDIENCE_RECENT_DAYS,
  type AudienceGrowthDay,
  type AudienceOverviewSummary,
  buildCumulativeGrowth,
} from '@/lib/audience/overview';
import { appUserIdFilter } from '@/lib/auth/app-user-id';
import { withDbSessionTx } from '@/lib/auth/session';
import { CACHE_TAGS, CACHE_TTL, createAudienceDataTag } from '@/lib/cache/tags';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { withTimeout } from '@/lib/resilience/primitives';
import type { AudienceMember } from '@/types';
import { getAudienceServerData } from './audience-data';

const MS_PER_DAY = 86_400_000;

export interface AudienceOverviewData extends AudienceOverviewSummary {
  /** Most recently active named people, share-gated. */
  readonly people: AudienceMember[];
}

interface AudienceOverviewCounts {
  readonly peopleCount: number;
  readonly recentPeopleCount: number;
  readonly anonymousCount: number;
  readonly daily: AudienceGrowthDay[];
}

/**
 * Two aggregate reads over one artist's audience: totals by kind, and named
 * people first seen per UTC day inside the growth window. Both use the
 * (creator_profile_id, ...) indexes and run once per cache window.
 */
async function fetchAudienceOverviewCounts(
  userId: string,
  profileId: string,
  nowMs: number
): Promise<AudienceOverviewCounts> {
  const recentSince = new Date(nowMs - AUDIENCE_RECENT_DAYS * MS_PER_DAY);
  const growthSince = new Date(nowMs - (AUDIENCE_GROWTH_DAYS - 1) * MS_PER_DAY);
  growthSince.setUTCHours(0, 0, 0, 0);

  return withDbSessionTx(
    async (tx, appUserId) => {
      const ownership = appUserId
        ? appUserIdFilter(appUserId)
        : drizzleSql<boolean>`true`;
      const scope = and(
        ownership,
        eq(audienceMembers.creatorProfileId, profileId)
      );

      const [totals] = await tx
        .select({
          peopleCount:
            drizzleSql<number>`count(*) filter (where ${audienceMembers.type} <> 'anonymous')`.mapWith(
              Number
            ),
          recentPeopleCount:
            drizzleSql<number>`count(*) filter (where ${audienceMembers.type} <> 'anonymous' and ${audienceMembers.firstSeenAt} >= ${recentSince})`.mapWith(
              Number
            ),
          anonymousCount:
            drizzleSql<number>`count(*) filter (where ${audienceMembers.type} = 'anonymous')`.mapWith(
              Number
            ),
        })
        .from(audienceMembers)
        .innerJoin(
          creatorProfiles,
          eq(audienceMembers.creatorProfileId, creatorProfiles.id)
        )
        .innerJoin(users, eq(creatorProfiles.userId, users.id))
        .where(scope);

      const dayExpr = drizzleSql<string>`to_char(${audienceMembers.firstSeenAt} at time zone 'UTC', 'YYYY-MM-DD')`;
      const daily = await tx
        .select({
          day: dayExpr,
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
            scope,
            ne(audienceMembers.type, 'anonymous'),
            gte(audienceMembers.firstSeenAt, growthSince)
          )
        )
        .groupBy(dayExpr);

      return {
        peopleCount: totals?.peopleCount ?? 0,
        recentPeopleCount: totals?.recentPeopleCount ?? 0,
        anonymousCount: totals?.anonymousCount ?? 0,
        daily: daily.map(row => ({ day: String(row.day), count: row.count })),
      };
    },
    { clerkUserId: userId }
  );
}

/**
 * Audience overview: how many people have left a name, how that grew, who
 * they are, and how many visitors have not left a name. Only stored fields;
 * named rows go through the same share gate as the full list.
 */
export async function getAudienceOverviewData(params: {
  readonly userId: string;
  readonly profileId: string;
  readonly nowMs: number;
}): Promise<AudienceOverviewData> {
  const { userId, profileId, nowMs } = params;
  const dayKey = new Date(nowMs).toISOString().slice(0, 10);

  const [counts, peopleData] = await Promise.all([
    withTimeout(
      unstable_cache(
        () => fetchAudienceOverviewCounts(userId, profileId, nowMs),
        ['audience-overview-v1', userId, profileId, dayKey],
        {
          revalidate: CACHE_TTL.MEDIUM,
          tags: [CACHE_TAGS.AUDIENCE_DATA, createAudienceDataTag(profileId)],
        }
      )(),
      { timeoutMs: 10_000, context: 'Audience overview counts' }
    ),
    getAudienceServerData({
      userId,
      selectedProfileId: profileId,
      searchParams: {
        page: '1',
        pageSize: String(AUDIENCE_OVERVIEW_PEOPLE_LIMIT),
        sort: 'lastSeen',
        direction: 'desc',
      },
      view: 'identified',
      includeDetails: true,
    }),
  ]);

  return {
    peopleCount: counts.peopleCount,
    recentPeopleCount: counts.recentPeopleCount,
    anonymousCount: counts.anonymousCount,
    growth: buildCumulativeGrowth(counts.daily, counts.peopleCount, nowMs),
    people: peopleData.rows,
  };
}
