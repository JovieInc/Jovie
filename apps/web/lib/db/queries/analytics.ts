import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  getTableName,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
} from 'drizzle-orm';
import { externalAccountSql } from '@/lib/accounts/internal-account';
import {
  type AuthorizedAnalyticsProfile,
  assertAuthorizedAnalyticsProfile,
  resolveAuthorizedAnalyticsProfile,
} from '@/lib/analytics/authorized-profile';
import {
  buildEvidenceReceiptSet,
  buildMetricReceipt,
  certifiedRateOrUnavailable,
  type EvidenceAvailability,
  type EvidenceLimitationCode,
  type MetricReceipt,
  measuredAvailability,
  resolveEvidenceWindow,
} from '@/lib/analytics/evidence-receipt';
import {
  computeCaptureRate,
  METRICS_CONTRACT_VERSION,
} from '@/lib/analytics/metrics';
import {
  RECENT_ACTIVITY_RANGE,
  resolveRangeStart,
  resolveRangeStartOrEpoch,
} from '@/lib/analytics/time-range';
import { setupDbSession } from '@/lib/auth/session';
import {
  type DbOrTransaction,
  db,
  doesTableExist,
  TABLE_NAMES,
} from '@/lib/db';
import { cacheQuery } from '@/lib/db/cache';
import { apiQuery, dashboardQuery } from '@/lib/db/query-timeout';
import {
  audienceActions,
  audienceMembers,
  clickEvents,
  dailyProfileViews,
  notificationSubscriptions,
} from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { recipientPreferences } from '@/lib/db/schema/recipient-preferences';
import { sqlTimestamp } from '@/lib/db/sql-helpers';
import type {
  AnalyticsRange,
  DashboardAnalyticsResponse,
  DashboardAnalyticsView,
  TourDateAnalyticsData,
} from '@/types/analytics';
import {
  type JsonArray,
  mapWeeklyReleaseClicks,
  parseJsonArray,
  type WeeklyReleaseClickRow,
} from './analytics-row-mapping';

type AggregateValue = string | number | null;

export async function getUserDashboardAnalytics(
  clerkUserId: string,
  range: AnalyticsRange,
  view: DashboardAnalyticsView
): Promise<DashboardAnalyticsResponse> {
  const scope = await resolveAuthorizedAnalyticsProfile(clerkUserId);
  return getDashboardAnalyticsForProfile(scope, range, view);
}

/** Load exactly the profile authorized before the outer cache lookup. */
export async function getDashboardAnalyticsForProfile(
  scope: AuthorizedAnalyticsProfile,
  range: AnalyticsRange,
  view: DashboardAnalyticsView
): Promise<DashboardAnalyticsResponse> {
  assertAuthorizedAnalyticsProfile(scope);

  // Defense-in-depth: set RLS session variable on the db connection
  // so the analytics CTE can query RLS-protected tables
  // (audience_members, notification_subscriptions) correctly.
  await setupDbSession(scope.userId);

  const creatorProfile = { id: scope.profileId };

  {
    // Canonical window semantics: rolling N × 24h windows ending at query
    // time, resolved by @/lib/analytics/time-range so every surface agrees.
    // One window + one as-of per request: the SAME resolved bounds feed the
    // SQL comparisons and the evidence receipts (JOV-6582).
    const now = new Date();
    const rangeStart = resolveRangeStart(range, now);
    const startDate = rangeStart ?? resolveRangeStartOrEpoch(range, now);
    const recentThreshold = resolveRangeStartOrEpoch(
      RECENT_ACTIVITY_RANGE,
      now
    );
    const hasDailyProfileViews = await doesTableExist(
      TABLE_NAMES.dailyProfileViews
    );
    // Canonical total views: daily_profile_views (written on /api/audience/visit
    // and /api/track click-implies-view). SUM(audience_members.visits) diverges
    // because (1) member visits predate the daily aggregate table, (2) seed scripts
    // write independent random values, and (3) other write paths (e.g. short-link
    // scans) increment member visits without daily_profile_views.
    //
    // Grain note (surfaced on the receipt, not silently absorbed): the lower
    // bound is DATE-only (view_date >= startDate's UTC date) because the
    // source table buckets per calendar day — it cannot express intraday
    // precision. Clicks/events compare against the full timestamp. Both use
    // the same resolved window; the receipt's `grain` + `limitation` fields
    // carry the difference.
    const viewsDateBound = startDate.toISOString().slice(0, 10);
    const totalViewsSelect = hasDailyProfileViews
      ? drizzleSql`(
          select coalesce(sum(${dailyProfileViews.viewCount}), 0)
          from ${dailyProfileViews}
          where ${dailyProfileViews.creatorProfileId} = ${creatorProfile.id}
            and ${dailyProfileViews.viewDate} >= ${viewsDateBound}
        )`
      : drizzleSql`0`;
    // Missing daily_profile_views = the view source is unavailable. The value
    // must NOT read as a measured zero (JOV-6582: missing source returns a
    // typed state, a successfully measured zero remains zero).
    const viewsAvailability: EvidenceAvailability = hasDailyProfileViews
      ? 'measured_zero'
      : 'unavailable';
    const viewsLimitations: EvidenceLimitationCode[] = hasDailyProfileViews
      ? ['source_grain_daily']
      : ['source_table_missing'];
    // Consolidated dashboard analytics into one SQL round trip.
    // Bot traffic is filtered via is_bot = false (column is NOT NULL since Wave 4a migration).
    // Cities, countries, and referrers are sourced from audience_members (visit data)
    // rather than click_events, so geo data appears even when visitors don't click links.
    // Top-list aggregates are cached for 5 minutes (JOV-1270).
    // Cache key accounts for tenant, view, range AND the metrics contract
    // version — a definition-version bump rotates the key so cached results
    // never serve receipts under an old definition.
    const aggregates = await cacheQuery(
      `analytics:dashboard:${creatorProfile.id}:${range}:${view}:${METRICS_CONTRACT_VERSION}`,
      () =>
        dashboardQuery(async () => {
          type AggRow = {
            top_cities: JsonArray<{ city: string | null; count: number }>;
            top_countries: JsonArray<{
              country: string | null;
              count: number;
            }>;
            top_referrers: JsonArray<{
              referrer: string | null;
              count: number;
            }>;
            top_operating_systems: JsonArray<{ os: string; count: number }>;
            total_views: AggregateValue;
            unique_views: AggregateValue;
            unique_users: AggregateValue;
            total_clicks: AggregateValue;
            spotify_clicks: AggregateValue;
            social_clicks: AggregateValue;
            tip_link_visits: AggregateValue;
            recent_clicks: AggregateValue;
            listen_clicks: AggregateValue;
            subscribers: AggregateValue;
            identified_users: AggregateValue;
            top_links: JsonArray<{
              id: string | null;
              url: string | null;
              clicks: number;
            }>;
          };
          const result = await db.execute<AggRow>(
            drizzleSql`
            with base_events as (
              select created_at, link_id, link_type, city, country, referrer, os
              from ${clickEvents}
              where ${clickEvents.creatorProfileId} = ${creatorProfile.id}
                and ${clickEvents.isBot} = false
            ),
            ranged_events as (
              select link_id, link_type, city, country, referrer, os
              from base_events
              where created_at >= ${sqlTimestamp(startDate)}
            ),
            recent_events as (
              select 1
              from base_events
              where created_at >= ${sqlTimestamp(recentThreshold)}
            ),
            top_cities as (
              select ${audienceMembers.geoCity} as city, count(*) as count
              from ${audienceMembers}
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.lastSeenAt} >= ${sqlTimestamp(startDate)}
                and ${audienceMembers.geoCity} is not null
              group by ${audienceMembers.geoCity}
              order by count desc
              limit 5
            ),
            top_countries as (
              select ${audienceMembers.geoCountry} as country, count(*) as count
              from ${audienceMembers}
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.lastSeenAt} >= ${sqlTimestamp(startDate)}
                and ${audienceMembers.geoCountry} is not null
              group by ${audienceMembers.geoCountry}
              order by count desc
              limit 5
            ),
            top_referrers as (
              -- Defensive: coalesce url/source keys. Production writes 'url' (see /api/audience/visit/route.ts),
              -- but seed data historically wrote 'source'. Coalesce ensures both formats surface correctly.
              select coalesce(r->>'url', r->>'source') as referrer, count(*) as count
              from ${audienceMembers},
                jsonb_array_elements(
                  case when jsonb_typeof(${audienceMembers.referrerHistory}) = 'array'
                    then ${audienceMembers.referrerHistory}
                    else '[]'::jsonb
                  end
                ) as r
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.lastSeenAt} >= ${sqlTimestamp(startDate)}
                and coalesce(r->>'url', r->>'source') is not null
              group by coalesce(r->>'url', r->>'source')
              order by count desc
              limit 5
            ),
            operating_system_clicks as (
              select case lower(trim(os))
                when 'ios' then 'iOS'
                when 'android' then 'Android'
                when 'macos' then 'macOS'
                when 'windows' then 'Windows'
                when 'linux' then 'Linux'
                when 'web' then 'Unknown'
                else coalesce(nullif(trim(os), ''), 'Unknown')
              end as os
              from ranged_events
            ),
            top_operating_systems as (
              select os, count(*) as count
              from operating_system_clicks
              group by os
              order by count desc, os
              limit 5
            ),
            top_links as (
              select link_id as id, link_type as url, count(*) as clicks
              from ranged_events
              where link_id is not null
              group by link_id, link_type
              order by clicks desc
              limit 5
            ),
            notification_recent as (
              select 1
              from ${notificationSubscriptions}
              where ${notificationSubscriptions.creatorProfileId} = ${creatorProfile.id}
                and ${notificationSubscriptions.createdAt} >= ${sqlTimestamp(startDate)}
            ),
            audience_recent as (
              select 1
              from ${audienceMembers}
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.lastSeenAt} >= ${sqlTimestamp(startDate)}
            ),
            audience_unique_views as (
              select 1
              from ${audienceMembers}
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.lastSeenAt} >= ${sqlTimestamp(startDate)}
                and not (
                  coalesce(${audienceMembers.tags}, '[]'::jsonb) @> '["bot"]'::jsonb
                )
            ),
            audience_identified as (
              select 1
              from ${audienceMembers}
              where ${audienceMembers.creatorProfileId} = ${creatorProfile.id}
                and ${audienceMembers.updatedAt} >= ${sqlTimestamp(startDate)}
                and ${audienceMembers.email} is not null
            )
            select
              ${totalViewsSelect} as total_views,
              (select count(*) from audience_unique_views) as unique_views,
              (select count(*) from audience_recent) as unique_users,
              (select count(*) from ranged_events) as total_clicks,
              (select count(*) from ranged_events where link_type = 'listen') as spotify_clicks,
              (select count(*) from ranged_events where link_type = 'social') as social_clicks,
              (select count(*) from ranged_events where link_type = 'tip') as tip_link_visits,
              (select count(*) from recent_events) as recent_clicks,
              (select count(*) from ranged_events where link_type = 'listen') as listen_clicks,
              (select count(*) from notification_recent) as subscribers,
              (select count(*) from audience_identified) as identified_users,
              coalesce((select json_agg(row_to_json(c)) from top_cities c), '[]'::json) as top_cities,
              coalesce((select json_agg(row_to_json(c)) from top_countries c), '[]'::json) as top_countries,
              coalesce((select json_agg(row_to_json(r)) from top_referrers r), '[]'::json) as top_referrers,
              coalesce((select json_agg(row_to_json(l)) from top_links l), '[]'::json) as top_links,
              coalesce((select json_agg(row_to_json(o)) from top_operating_systems o), '[]'::json) as top_operating_systems
            ;
          `
          );
          return result.rows?.[0];
        }),
      { ttlSeconds: 300 }
    );

    const totalViews = Number(aggregates?.total_views ?? 0);
    const uniqueViews = Number(aggregates?.unique_views ?? 0);
    const subscribers = Number(aggregates?.subscribers ?? 0);

    // ─── Evidence receipts (JOV-6582) ───────────────────────────────────
    // Built from the SAME aggregates the response fields use — receipts are
    // a lens over the measured values, never a second computation. The
    // window/as-of/scope are resolved once per request.
    const totalClicks = Number(aggregates?.total_clicks ?? 0);
    const uniqueUsers = Number(aggregates?.unique_users ?? 0);

    const evidenceContext = {
      profileId: creatorProfile.id,
      rangeEnd: now,
      resolvedRangeStart: rangeStart,
      sourceWatermark: now,
    } as const;
    const evidenceWindow = resolveEvidenceWindow(now, rangeStart);

    const viewsLimitationDetail = hasDailyProfileViews
      ? 'Profile views come from a date-bucketed source; the window lower bound is the start date (UTC), so values are not intraday-precise.'
      : 'daily_profile_views source is missing; profile_views cannot be measured and the reported value is NOT a measured zero.';

    const metricReceipts: MetricReceipt[] = [
      buildMetricReceipt(
        {
          metric: 'profile_views',
          value: totalViews,
          grain: 'daily_bucket',
          availability: viewsAvailability,
          limitations: viewsLimitations,
          limitationDetail: viewsLimitationDetail,
        },
        evidenceContext,
        evidenceWindow
      ),
      buildMetricReceipt(
        {
          metric: 'unique_users',
          value: uniqueUsers,
          grain: 'member_snapshot',
          availability: measuredAvailability(uniqueUsers),
        },
        evidenceContext,
        evidenceWindow
      ),
      buildMetricReceipt(
        {
          metric: 'subscribers',
          value: subscribers,
          grain: 'event',
          availability: measuredAvailability(subscribers),
        },
        evidenceContext,
        evidenceWindow
      ),
      buildMetricReceipt(
        {
          metric: 'total_clicks',
          value: totalClicks,
          grain: 'event',
          availability: measuredAvailability(totalClicks),
        },
        evidenceContext,
        evidenceWindow
      ),
      // Rates are certified only when both sides were measured; unknown
      // denominators emit `unavailable` receipts, never a confident rate.
      certifiedRateOrUnavailable(
        'ctr',
        totalClicks,
        hasDailyProfileViews ? totalViews : null,
        evidenceContext,
        evidenceWindow
      ),
      certifiedRateOrUnavailable(
        'capture_rate',
        subscribers,
        uniqueUsers,
        evidenceContext,
        evidenceWindow
      ),
    ];

    const evidence = buildEvidenceReceiptSet(metricReceipts, evidenceContext);

    const base: DashboardAnalyticsResponse = {
      view,
      profile_views: totalViews,
      unique_views: uniqueViews,
      unique_users: Number(aggregates?.unique_users ?? 0),
      subscribers,
      evidence,
      top_cities: parseJsonArray<{ city: string | null; count: number }>(
        aggregates?.top_cities ?? []
      )
        .filter(row => Boolean(row.city))
        .map(row => ({ city: row.city as string, count: Number(row.count) })),
      top_countries: parseJsonArray<{ country: string | null; count: number }>(
        aggregates?.top_countries ?? []
      )
        .filter(row => Boolean(row.country))
        .map(row => ({
          country: row.country as string,
          count: Number(row.count),
        })),
      top_referrers: parseJsonArray<{
        referrer: string | null;
        count: number;
      }>(aggregates?.top_referrers ?? []).map(row => ({
        referrer: row.referrer ?? '',
        count: Number(row.count),
      })),
      top_operating_systems: parseJsonArray<{ os: string; count: number }>(
        aggregates?.top_operating_systems ?? []
      ).map(row => ({ os: row.os, count: Number(row.count) })),
      top_links: parseJsonArray<{
        id: string | null;
        url: string | null;
        clicks: number;
      }>(aggregates?.top_links ?? []).map(row => ({
        id: row.id ?? 'unknown',
        url: row.url ?? '',
        clicks: Number(row.clicks),
      })),
      tip_link_visits: Number(aggregates?.tip_link_visits ?? 0),
    };

    if (view === 'traffic') {
      return base;
    }

    // Canonical capture rate derivation — see lib/analytics/metrics.ts.
    const captureRate = computeCaptureRate(subscribers, uniqueUsers);

    return {
      ...base,
      total_clicks: Number(aggregates?.total_clicks ?? 0),
      spotify_clicks: Number(aggregates?.spotify_clicks ?? 0),
      social_clicks: Number(aggregates?.social_clicks ?? 0),
      recent_clicks: Number(aggregates?.recent_clicks ?? 0),
      listen_clicks: Number(aggregates?.listen_clicks ?? 0),
      identified_users: Number(aggregates?.identified_users ?? 0),
      capture_rate: captureRate,
    };
  }
}

// ─── Tour Date Analytics ─────────────────────────────────────────────

/**
 * Get analytics for a specific tour date.
 * Queries click events where metadata->>'contentType' = 'tour_date'
 * and metadata->>'contentId' matches the tour date ID.
 */
export async function getTourDateAnalytics(
  tourDateId: string,
  creatorProfileId: string
): Promise<TourDateAnalyticsData> {
  const result = await apiQuery(
    () =>
      db
        .execute<{
          ticket_clicks: AggregateValue;
          top_cities: JsonArray<{ city: string | null; count: number }>;
          top_referrers: JsonArray<{ referrer: string | null; count: number }>;
        }>(
          drizzleSql`
            with tour_clicks as (
              select city, referrer
              from ${clickEvents}
              where ${clickEvents.creatorProfileId} = ${creatorProfileId}
                and ${clickEvents.isBot} = false
                and ${clickEvents.metadata}->>'contentType' = 'tour_date'
                and ${clickEvents.metadata}->>'contentId' = ${tourDateId}
            ),
            top_cities as (
              select city, count(*) as count
              from tour_clicks
              where city is not null
              group by city
              order by count desc
              limit 5
            ),
            top_referrers as (
              select referrer, count(*) as count
              from tour_clicks
              where referrer is not null
              group by referrer
              order by count desc
              limit 3
            )
            select
              (select count(*) from tour_clicks) as ticket_clicks,
              coalesce((select json_agg(row_to_json(c)) from top_cities c), '[]'::json) as top_cities,
              coalesce((select json_agg(row_to_json(r)) from top_referrers r), '[]'::json) as top_referrers
            ;
          `
        )
        .then(res => res.rows?.[0]),
    'getTourDateAnalytics'
  );

  return {
    ticketClicks: Number(result?.ticket_clicks ?? 0),
    topCities: parseJsonArray<{ city: string | null; count: number }>(
      result?.top_cities ?? []
    )
      .filter(row => Boolean(row.city))
      .map(row => ({ city: row.city as string, count: Number(row.count) })),
    topReferrers: parseJsonArray<{ referrer: string | null; count: number }>(
      result?.top_referrers ?? []
    ).map(row => ({
      referrer: row.referrer ?? '',
      count: Number(row.count),
    })),
  };
}

// Function to record a click event
export async function recordClickEvent(
  creatorProfileId: string,
  linkType: 'listen' | 'social' | 'other',
  linkId?: string,
  metadata: Record<string, unknown> = {}
) {
  const request = {
    creatorProfileId,
    linkType,
    ...(linkId && { linkId }),
    ...metadata,
  };

  const [event] = await db.insert(clickEvents).values(request).returning();

  return event;
}

export function releaseClickRows(profileId: string, releaseId: string) {
  return drizzleSql`select created_at, metadata, link_type, is_bot from ${clickEvents}
    where ${clickEvents.creatorProfileId} = ${profileId}
      and ${clickEvents.metadata} ->> 'contentId' = ${releaseId}
      and ${clickEvents.metadata} ->> 'contentType' = 'release'`;
}

/** Per-release smart-link clicks for the trailing 7 UTC days (oldest first,
 * zero-filled). Releases with no events are absent: callers hide the sparkline. */
export async function getWeeklyReleaseClickSeries(
  creatorProfileId: string
): Promise<Map<string, number[]>> {
  const startDay = new Date(Date.now() - 6 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const result = await db.execute<WeeklyReleaseClickRow>(
    drizzleSql`
      select
        ${clickEvents.metadata} ->> 'contentId' as release_id,
        (${clickEvents.createdAt} at time zone 'UTC')::date - ${startDay}::date as day,
        count(*) as clicks
      from ${clickEvents}
      where ${clickEvents.creatorProfileId} = ${creatorProfileId}
        and ${clickEvents.isBot} = false
        and ${clickEvents.createdAt} >= ${startDay}::date
        and ${clickEvents.metadata} ->> 'contentType' = 'release'
        and ${clickEvents.metadata} ->> 'contentId' is not null
      group by release_id, day
    `
  );
  return mapWeeklyReleaseClicks(result.rows ?? []);
}

/** Weekly click totals (the releases-list weekly metric), summed from the series. */
export async function getWeeklyReleaseClickCounts(
  creatorProfileId: string
): Promise<Map<string, number>> {
  const series = await getWeeklyReleaseClickSeries(creatorProfileId);
  return new Map(
    [...series].map(([id, days]) => [id, days.reduce((a, b) => a + b, 0)])
  );
}

/**
 * Retention evidence for JOV-3374. This intentionally scans the full event
 * history: a release with any recorded engagement must never be hard-deleted.
 */
export async function hasReleaseClickAnalytics(
  creatorProfileId: string,
  releaseId: string
): Promise<boolean> {
  const result = await db.execute<{ has_analytics: boolean }>(
    drizzleSql`
      select exists (
        select 1
        from ${clickEvents}
        where ${clickEvents.creatorProfileId} = ${creatorProfileId}
          and ${clickEvents.metadata} ->> 'contentId' = ${releaseId}
      ) as has_analytics
    `
  );

  return result.rows?.[0]?.has_analytics === true;
}

/**
 * Canonical `profile_views` for a public profile handle.
 *
 * Formula matches CANONICAL_METRICS.profile_views in lib/analytics/metrics.ts:
 * SUM(daily_profile_views.view_count) for the creator profile, optionally
 * bounded by view_date. Callers outside this query file must not aggregate
 * daily_profile_views themselves.
 */
export async function getCanonicalProfileViews(input: {
  readonly handle: string;
  readonly start?: Date;
  readonly end?: Date;
}): Promise<number> {
  const conditions = [eq(creatorProfiles.username, input.handle)];
  if (input.start) {
    conditions.push(
      gte(dailyProfileViews.viewDate, input.start.toISOString().slice(0, 10))
    );
  }
  if (input.end) {
    conditions.push(
      lte(dailyProfileViews.viewDate, input.end.toISOString().slice(0, 10))
    );
  }

  const [row] = await db
    .select({
      views: drizzleSql<number>`coalesce(sum(${dailyProfileViews.viewCount}), 0)`,
    })
    .from(dailyProfileViews)
    .innerJoin(
      creatorProfiles,
      eq(dailyProfileViews.creatorProfileId, creatorProfiles.id)
    )
    .where(and(...conditions));

  return Number(row?.views ?? 0);
}

/**
 * Phone numbers with a confirmed, consented, non-unsubscribed subscription
 * for the given creator profile. `smsConsentAt` is the TCPA consent ledger —
 * without it the recipient is never sendable for a marketing blast.
 */
export async function listConsentedSmsRecipientPhones(
  creatorProfileId: string,
  limit: number
): Promise<readonly string[]> {
  const rows = await db
    .select({ phone: notificationSubscriptions.phone })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, creatorProfileId),
        isNotNull(notificationSubscriptions.phone),
        isNotNull(notificationSubscriptions.confirmedAt),
        isNotNull(notificationSubscriptions.smsConsentAt),
        isNull(notificationSubscriptions.unsubscribedAt)
      )
    )
    .limit(limit);

  return rows
    .map(row => row.phone)
    .filter((phone): phone is string => Boolean(phone));
}

export const hasConfirmedSubscriber =
  () => drizzleSql`exists (select 1 from ${notificationSubscriptions}
  where ${notificationSubscriptions.creatorProfileId} = ${creatorProfiles.id}
    and ${notificationSubscriptions.confirmedAt} is not null
    and ${notificationSubscriptions.unsubscribedAt} is null)`;

/** Preserve revoked duplicates for consent chronology on the authorized RLS transaction. */
export async function listEmailSubscriberExportCandidates(
  tx: DbOrTransaction,
  profileId: string,
  selectedIds?: string[]
) {
  const selected = selectedIds
    ? await tx
        .select({ email: notificationSubscriptions.email })
        .from(notificationSubscriptions)
        .where(
          and(
            eq(notificationSubscriptions.creatorProfileId, profileId),
            eq(notificationSubscriptions.channel, 'email'),
            inArray(notificationSubscriptions.id, selectedIds)
          )
        )
    : null;
  const emails = selected?.flatMap(({ email }) =>
    email ? [email.trim().toLowerCase()] : []
  );
  const selectedEmails = emails ? [...new Set(emails)] : null;
  if (selectedEmails?.length === 0) return [];
  return tx
    .select({
      id: notificationSubscriptions.id,
      email: notificationSubscriptions.email,
      name: notificationSubscriptions.name,
      countryCode: notificationSubscriptions.countryCode,
      channel: notificationSubscriptions.channel,
      createdAt: notificationSubscriptions.createdAt,
      confirmedAt: notificationSubscriptions.confirmedAt,
      unsubscribedAt: notificationSubscriptions.unsubscribedAt,
      artistEmailOptInAt: notificationSubscriptions.artistEmailOptInAt,
      artistEmailOptOutAt: notificationSubscriptions.artistEmailOptOutAt,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, profileId),
        eq(notificationSubscriptions.channel, 'email'),
        isNotNull(notificationSubscriptions.email),
        selectedEmails
          ? inArray(
              drizzleSql`lower(trim(${notificationSubscriptions.email}))`,
              selectedEmails
            )
          : undefined
      )
    )
    .orderBy(
      desc(notificationSubscriptions.createdAt),
      desc(notificationSubscriptions.id)
    )
    .limit(10001);
}

/** Canonical profile_views across public claimed profiles, excluding internal accounts.
 * Missing tables remain unmeasured; errors propagate to the evidence loader. */
export async function getCanonicalCustomerProfileExposure(
  windowDays: number
): Promise<{
  readonly count: number;
  readonly latestAt: string | null;
} | null> {
  if (
    !(await doesTableExist(TABLE_NAMES.creatorProfiles)) ||
    !(await doesTableExist(TABLE_NAMES.dailyProfileViews))
  ) {
    return null;
  }
  const [row] = await db
    .select({
      count: drizzleSql<number>`coalesce(sum(${dailyProfileViews.viewCount}), 0)::int`,
      latest: drizzleSql<string | null>`max(${dailyProfileViews.viewDate})`,
    })
    .from(dailyProfileViews)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, dailyProfileViews.creatorProfileId)
    )
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(
      and(
        drizzleSql`${dailyProfileViews.viewDate} >= current_date - ${windowDays}::int`,
        eq(creatorProfiles.isPublic, true),
        eq(creatorProfiles.isClaimed, true),
        externalAccountSql()
      )
    );

  return { count: Number(row?.count ?? 0), latestAt: row?.latest ?? null };
}

/** Canonical total_clicks across public claimed profiles, excluding internal accounts.
 * Missing tables remain unmeasured; errors propagate to the evidence loader. */
export async function getCanonicalCustomerLinkOutcome(
  windowDays: number
): Promise<{
  readonly count: number;
  readonly latestAt: string | null;
} | null> {
  if (
    !(await doesTableExist(TABLE_NAMES.creatorProfiles)) ||
    !(await doesTableExist(getTableName(clickEvents)))
  ) {
    return null;
  }
  const [row] = await db
    .select({
      count: drizzleSql<number>`count(*)::int`,
      latest: drizzleSql<
        string | null
      >`max(${clickEvents.createdAt}::date)::text`,
    })
    .from(clickEvents)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, clickEvents.creatorProfileId)
    )
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(
      and(
        drizzleSql`${clickEvents.createdAt} >= now() - make_interval(days => ${windowDays})`,
        eq(clickEvents.isBot, false),
        eq(creatorProfiles.isPublic, true),
        eq(creatorProfiles.isClaimed, true),
        externalAccountSql()
      )
    );

  return { count: Number(row?.count ?? 0), latestAt: row?.latest ?? null };
}

/**
 * Tenant fence for historical audience relationships. A click or source link
 * may be attached only when that row belongs to the member's creator profile.
 * This is an existence check, not a metrics aggregate.
 */
export async function hasUnownedAudienceRelationship(
  tx: DbOrTransaction,
  creatorProfileId: string,
  relationships: readonly {
    readonly sourceLinkId: string | null;
    readonly clickEventId: string | null;
  }[]
): Promise<boolean> {
  const result = await tx.execute<{ invalid: string }>(drizzleSql`
    SELECT count(*)::text AS invalid FROM jsonb_to_recordset(
      ${JSON.stringify(
        relationships.map(row => ({
          source: row.sourceLinkId,
          click: row.clickEventId,
        }))
      )}::jsonb
    ) AS relation(source uuid, click uuid)
    WHERE (source IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM audience_source_links WHERE id = source AND creator_profile_id = ${creatorProfileId}::uuid
    )) OR (click IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM ${clickEvents} WHERE id = click AND creator_profile_id = ${creatorProfileId}::uuid
    ))
  `);
  return result.rows[0]?.invalid !== '0';
}

// The visit writer buckets totals at UTC midnight. Timestamped visits can
// split those buckets at local midnight only when the two sources agree.
export async function getProfileViewDays(
  scope: AuthorizedAnalyticsProfile,
  days: 7 | 14,
  now = new Date()
): Promise<number[] | undefined> {
  assertAuthorizedAnalyticsProfile(scope);
  await setupDbSession(scope.userId);
  if (!(await doesTableExist('daily_profile_views'))) return undefined;
  const { rows } = await db.execute<{
    age: number;
    views: number;
    verified: boolean;
  }>(drizzleSql`
 with artist as (
   select coalesce(${recipientPreferences.timezone}, 'UTC') as zone,
          ${now.toISOString()}::timestamptz as instant
   from ${users}
   left join ${recipientPreferences} on ${recipientPreferences.betterAuthUserId} = ${users.betterAuthUserId}
   where ${users.id} = ${scope.userId}
 ), bounds as (
   select *, (instant at time zone zone)::date as today from artist
 ), buckets as (
   select zone, today, instant, d::date as utc_day, coalesce(${dailyProfileViews.viewCount},0) as total
   from bounds cross join lateral generate_series(
     ((today - ${days - 1}::int)::timestamp at time zone zone at time zone 'UTC')::date::timestamp,
     instant at time zone 'UTC', interval '1 day'
   ) as d
   left join ${dailyProfileViews} on ${dailyProfileViews.creatorProfileId} = ${scope.profileId}
     and ${dailyProfileViews.viewDate} = d::date
 )
 select today - coalesce(local_day,utc_day) as age,
   case when zone = 'UTC' then total else coalesce(visits,0) end as views,
   zone = 'UTC' or coalesce(sum(visits) over (partition by utc_day),0) = total as verified
 from buckets left join lateral (
   select (${audienceActions.timestamp} at time zone zone)::date as local_day, count(*)::int as visits
   from ${audienceActions}
   join ${audienceMembers} on ${audienceMembers.id} = ${audienceActions.audienceMemberId}
   where zone <> 'UTC' and ${audienceActions.creatorProfileId} = ${scope.profileId}
     and ${audienceMembers.creatorProfileId} = ${scope.profileId}
     and not (coalesce(${audienceMembers.tags}, '[]'::jsonb) @> '["bot"]'::jsonb)
     and ${audienceActions.eventType} = 'profile_visited'
     and ${audienceActions.timestamp} >= (utc_day::timestamp at time zone 'UTC')
     and ${audienceActions.timestamp} < ((utc_day + 1)::timestamp at time zone 'UTC')
     and ${audienceActions.timestamp} <= instant
   group by 1
 ) events on true
 `);
  if (!rows.length || rows.some(row => !row.verified)) return undefined;
  const counts = new Array<number>(days).fill(0);
  for (const { age, views } of rows) {
    if (age >= 0 && age < days) counts[days - 1 - age] += views;
  }
  return counts;
}
