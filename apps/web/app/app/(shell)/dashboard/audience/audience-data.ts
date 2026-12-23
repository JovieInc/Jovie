import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  gt,
  gte,
  ne,
  or,
  type SQL,
} from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import {
  AUDIENCE_GROWTH_DAYS,
  AUDIENCE_OVERVIEW_PEOPLE_LIMIT,
  AUDIENCE_RECENT_DAYS,
  type AudienceGrowthDay,
  type AudienceOverviewSummary,
  buildCumulativeGrowth,
} from '@/lib/audience/overview';
import { applyShareGate } from '@/lib/audience/share-gate';
import { loadSharedContactKeys } from '@/lib/audience/share-gate.server';
import { appUserIdFilter } from '@/lib/auth/app-user-id';
import { withDbSessionTx } from '@/lib/auth/session';
import { CACHE_TAGS, CACHE_TTL, createAudienceDataTag } from '@/lib/cache/tags';
import { doesColumnExist } from '@/lib/db';
import {
  buildCursorCondition,
  decodeCursor,
  encodeCursor,
} from '@/lib/db/queries/audience-cursor';
import { audienceMembers, clickEvents } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { tipAudience } from '@/lib/db/schema/tip-audience';
import {
  buildArtistEmailState,
  isArtistEmailOptedIn,
  readArtistEmailReadyFromSettings,
} from '@/lib/notifications/artist-email';
import { withTimeout } from '@/lib/resilience/primitives';
import { formatCountryLabel } from '@/lib/utils/audience';
import { toISOStringOrNull } from '@/lib/utils/date';
import { safeDecodeURIComponent } from '@/lib/utils/string-utils';
import type {
  AudienceAction,
  AudienceIntentLevel,
  AudienceMember,
  AudienceMemberType,
  AudienceReferrer,
  AudienceUtmParams,
} from '@/types';

export type AudienceMode = 'members' | 'subscribers';

export type AudienceView = 'all' | 'identified' | 'anonymous';

export type AudienceServerRow = AudienceMember;

export interface AudienceServerData {
  mode: AudienceMode;
  view: AudienceView;
  rows: AudienceServerRow[];
  /** Null — exact COUNT queries are skipped per JOV-1262/JOV-1264. Use hasMore/nextCursor for pagination. */
  total: number | null;
  page: number;
  pageSize: number;
  sort: string;
  direction: 'asc' | 'desc';
  /** Opaque cursor token for the next page; null when no further pages. */
  nextCursor: string | null;
  /** True when more rows exist beyond the current page. */
  hasMore: boolean;
  /** Null — exact COUNT queries are skipped per JOV-1262 to avoid per-page DB overhead. */
  subscriberCount: number | null;
  /** Null — exact COUNT queries are skipped per JOV-1262 to avoid per-page DB overhead. */
  totalAudienceCount: number | null;
}

/**
 * Database session transaction type from withDbSessionTx
 */
export type DbSessionTx = Parameters<Parameters<typeof withDbSessionTx>[0]>[0];

const DEFAULT_MEMBER_SORT = 'lastSeen' as const;
const DEFAULT_SUBSCRIBER_SORT = 'createdAt' as const;

const memberQuerySchema = z.object({
  /** Opaque keyset cursor for next-page fetch. When present, page is ignored (JOV-1254). */
  cursor: z.string().optional(),
  /** @deprecated Use cursor instead. */
  page: z.preprocess(val => Number(val ?? 1), z.number().int().min(1)),
  pageSize: z.preprocess(
    val => Number(val ?? 10),
    z.number().int().min(1).max(100)
  ),
  sort: z
    .enum(['lastSeen', 'visits', 'intent', 'type', 'engagement', 'createdAt'])
    .default(DEFAULT_MEMBER_SORT),
  direction: z.enum(['asc', 'desc']).default('desc'),
});

const subscriberQuerySchema = z.object({
  /** Opaque keyset cursor for next-page fetch. When present, page is ignored (JOV-1261). */
  cursor: z.string().optional(),
  /** @deprecated Use cursor instead. */
  page: z.preprocess(val => Number(val ?? 1), z.number().int().min(1)),
  pageSize: z.preprocess(
    val => Number(val ?? 10),
    z.number().int().min(1).max(100)
  ),
  // email/phone sorts removed: row order would leak ordering of hidden identifiers.
  sort: z.enum(['country', 'createdAt']).default('createdAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
});

const MEMBER_SORT_COLUMNS = {
  lastSeen: audienceMembers.lastSeenAt,
  visits: audienceMembers.visits,
  intent: audienceMembers.intentLevel,
  type: audienceMembers.type,
  engagement: audienceMembers.engagementScore,
  createdAt: audienceMembers.firstSeenAt,
} as const;

export interface AudienceMemberColumnAvailability {
  hasActiveAlerts: boolean;
  activeAlertChannels: boolean;
  lastAlertConfirmedAt: boolean;
}

const FALLBACK_AUDIENCE_MEMBER_COLUMN_AVAILABILITY: AudienceMemberColumnAvailability =
  {
    hasActiveAlerts: false,
    activeAlertChannels: false,
    lastAlertConfirmedAt: false,
  };

async function getAudienceMemberColumnAvailability(): Promise<AudienceMemberColumnAvailability> {
  const [hasActiveAlerts, activeAlertChannels, lastAlertConfirmedAt] =
    await Promise.all([
      doesColumnExist('audience_members', 'has_active_alerts'),
      doesColumnExist('audience_members', 'active_alert_channels'),
      doesColumnExist('audience_members', 'last_alert_confirmed_at'),
    ]);

  return {
    hasActiveAlerts,
    activeAlertChannels,
    lastAlertConfirmedAt,
  };
}

/**
 * Build ownership filter based on the authenticated app user ID.
 */
function buildOwnershipFilter(appUserId: string | null) {
  return appUserId ? appUserIdFilter(appUserId) : drizzleSql<boolean>`true`;
}

/**
 * Build member ID filter (optional)
 */
function buildMemberIdFilter(memberId: string | undefined) {
  return memberId
    ? eq(audienceMembers.id, memberId)
    : drizzleSql<boolean>`true`;
}

/**
 * Transform raw database row to AudienceServerRow
 */
function transformMemberRow(member: {
  id: string;
  type: AudienceMemberType;
  displayName: string | null;
  visits: number;
  engagementScore: number;
  intentLevel: AudienceIntentLevel;
  geoCity: string | null;
  geoCountry: string | null;
  deviceType: string | null;
  latestActions: unknown[] | Record<string, unknown>[] | null;
  referrerHistory: unknown[] | Record<string, unknown>[] | null;
  utmParams: AudienceUtmParams | null;
  email: string | null;
  phone: string | null;
  spotifyConnected: boolean | null;
  purchaseCount: number;
  tipAmountTotalCents: number | null;
  tipCount: number | null;
  ltvStreamingClicks: number | null;
  ltvTipClickValueCents: number | null;
  ltvMerchSalesCents: number | null;
  ltvTicketSalesCents: number | null;
  tags: string[] | null;
  lastSeenAt: Date;
  hasActiveAlerts: boolean | null;
  activeAlertChannels: unknown;
  lastAlertConfirmedAt: Date | null;
}): AudienceServerRow {
  return {
    id: member.id,
    type: member.type,
    displayName: member.displayName ?? null,
    locationLabel: normalizeLocationLabel(member.geoCity, member.geoCountry),
    geoCity: member.geoCity,
    geoCountry: member.geoCountry,
    visits: member.visits,
    engagementScore: member.engagementScore,
    intentLevel: member.intentLevel,
    latestActions: normalizeLatestActions(member.latestActions),
    referrerHistory: normalizeReferrerHistory(member.referrerHistory),
    utmParams: normalizeUtmParams(member.utmParams),
    email: member.email,
    phone: member.phone,
    // Fail closed; the per-request share gate decides (see getAudienceServerData).
    emailVisibleToArtist: false,
    spotifyConnected: Boolean(member.spotifyConnected),
    purchaseCount: member.purchaseCount,
    tipAmountTotalCents: member.tipAmountTotalCents ?? 0,
    tipCount: member.tipCount ?? 0,
    ltvStreamingClicks: member.ltvStreamingClicks ?? 0,
    ltvTipClickValueCents: member.ltvTipClickValueCents ?? 0,
    ltvMerchSalesCents: member.ltvMerchSalesCents ?? 0,
    ltvTicketSalesCents: member.ltvTicketSalesCents ?? 0,
    tags: Array.isArray(member.tags) ? member.tags : [],
    deviceType: member.deviceType,
    lastSeenAt: toISOStringOrNull(member.lastSeenAt),
    hasActiveAlerts: Boolean(member.hasActiveAlerts),
    activeAlertChannels: normalizeAlertChannels(member.activeAlertChannels),
    lastAlertConfirmedAt: toISOStringOrNull(member.lastAlertConfirmedAt),
  };
}

const ALERT_CHANNEL_VALUES = new Set(['sms', 'email', 'push']);

function normalizeAlertChannels(
  value: unknown
): Array<'sms' | 'email' | 'push'> {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (c): c is 'sms' | 'email' | 'push' =>
      typeof c === 'string' && ALERT_CHANNEL_VALUES.has(c)
  );
}

function normalizeLocationLabel(
  geoCity: string | null,
  geoCountry: string | null
) {
  // Decode URL-encoded location parts (e.g., %20 -> space, + -> space)
  const parts = [geoCity, geoCountry]
    .filter(Boolean)
    .map(part => safeDecodeURIComponent(part as string));
  return parts.length ? parts.join(', ') : 'Unknown';
}

function isAudienceAction(value: unknown): value is AudienceAction {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.label === 'string' && record.label.length > 0;
}

function normalizeLatestActions(value: unknown): AudienceAction[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isAudienceAction).map(action => ({
    label: action.label,
    emoji: typeof action.emoji === 'string' ? action.emoji : undefined,
    platform: typeof action.platform === 'string' ? action.platform : undefined,
    timestamp:
      typeof action.timestamp === 'string' ? action.timestamp : undefined,
  }));
}

function isAudienceReferrer(value: unknown): value is AudienceReferrer {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.url === 'string' && record.url.length > 0;
}

function normalizeReferrerHistory(value: unknown): AudienceReferrer[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isAudienceReferrer).map(referrer => ({
    url: referrer.url,
    timestamp:
      typeof referrer.timestamp === 'string' ? referrer.timestamp : undefined,
  }));
}

function normalizeUtmParams(value: unknown): AudienceUtmParams {
  if (!value || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const result: AudienceUtmParams = {};
  if (typeof record.source === 'string') result.source = record.source;
  if (typeof record.medium === 'string') result.medium = record.medium;
  if (typeof record.campaign === 'string') result.campaign = record.campaign;
  if (typeof record.content === 'string') result.content = record.content;
  if (typeof record.term === 'string') result.term = record.term;
  return result;
}

/** Default member query params when validation fails */
const DEFAULT_MEMBER_PARAMS = {
  cursor: undefined,
  page: 1,
  pageSize: 10,
  sort: DEFAULT_MEMBER_SORT,
  direction: 'desc' as const,
};

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Parse and validate member query parameters
 */
function parseMemberQueryParams(searchParams: SearchParams) {
  const parsed = memberQuerySchema.safeParse({
    cursor: searchParams.cursor,
    page: searchParams.page,
    pageSize: searchParams.pageSize,
    sort: searchParams.sort ?? undefined,
    direction: searchParams.direction ?? undefined,
  });
  return parsed.success ? parsed.data : DEFAULT_MEMBER_PARAMS;
}

/**
 * Build the click-events aggregation subquery.
 *
 * Pre-aggregates streaming clicks and tip click values per audience member
 * in a single pass, replacing per-row correlated subqueries that previously
 * executed N times (once per result row). Scoped to a single creator profile
 * to avoid full-table aggregation.
 */
function buildClickAggSubquery(tx: DbSessionTx, profileId: string) {
  return tx
    .select({
      audienceMemberId: clickEvents.audienceMemberId,
      streamingClicks:
        drizzleSql<number>`COALESCE(COUNT(*) FILTER (WHERE ${clickEvents.linkType} = 'listen' AND ${clickEvents.isBot} = false), 0)`.as(
          'streaming_clicks'
        ),
      tipClickValueCents:
        drizzleSql<number>`COALESCE(SUM(CASE WHEN ${clickEvents.linkType} = 'tip' AND ${clickEvents.isBot} = false THEN COALESCE((NULLIF(${clickEvents.metadata} ->> 'tipAmountCents', '')::integer), 500) ELSE 0 END), 0)`.as(
          'tip_click_value_cents'
        ),
    })
    .from(clickEvents)
    .where(eq(clickEvents.creatorProfileId, profileId))
    .groupBy(clickEvents.audienceMemberId)
    .as('click_agg');
}

/**
 * Build select fields for member query
 */
function buildMemberSelectFields(
  includeDetails: boolean,
  clickAgg: ReturnType<typeof buildClickAggSubquery>,
  columns: AudienceMemberColumnAvailability = FALLBACK_AUDIENCE_MEMBER_COLUMN_AVAILABILITY
) {
  return {
    id: audienceMembers.id,
    type: audienceMembers.type,
    displayName: audienceMembers.displayName,
    visits: audienceMembers.visits,
    engagementScore: audienceMembers.engagementScore,
    intentLevel: audienceMembers.intentLevel,
    geoCity: audienceMembers.geoCity,
    geoCountry: audienceMembers.geoCountry,
    deviceType: audienceMembers.deviceType,
    latestActions: includeDetails
      ? audienceMembers.latestActions
      : drizzleSql<unknown[]>`ARRAY[]::jsonb[]`,
    referrerHistory: includeDetails
      ? audienceMembers.referrerHistory
      : drizzleSql<unknown[]>`ARRAY[]::jsonb[]`,
    utmParams: audienceMembers.utmParams,
    email: audienceMembers.email,
    phone: audienceMembers.phone,
    spotifyConnected: audienceMembers.spotifyConnected,
    purchaseCount: audienceMembers.purchaseCount,
    tipAmountTotalCents:
      drizzleSql<number>`COALESCE(${tipAudience.tipAmountTotalCents}, 0)`.as(
        'tip_amount_total_cents'
      ),
    tipCount: drizzleSql<number>`COALESCE(${tipAudience.tipCount}, 0)`.as(
      'tip_count'
    ),
    ltvStreamingClicks:
      drizzleSql<number>`COALESCE(${clickAgg.streamingClicks}, 0)`.as(
        'ltv_streaming_clicks'
      ),
    ltvTipClickValueCents:
      drizzleSql<number>`COALESCE(${clickAgg.tipClickValueCents}, 0)`.as(
        'ltv_tip_click_value_cents'
      ),
    ltvMerchSalesCents: drizzleSql<number>`0`.as('ltv_merch_sales_cents'),
    ltvTicketSalesCents: drizzleSql<number>`0`.as('ltv_ticket_sales_cents'),
    tags: audienceMembers.tags,
    lastSeenAt: audienceMembers.lastSeenAt,
    hasActiveAlerts: columns.hasActiveAlerts
      ? audienceMembers.hasActiveAlerts
      : drizzleSql<boolean>`false`.as('has_active_alerts'),
    activeAlertChannels: columns.activeAlertChannels
      ? audienceMembers.activeAlertChannels
      : drizzleSql<unknown[]>`'[]'::jsonb`.as('active_alert_channels'),
    lastAlertConfirmedAt: columns.lastAlertConfirmedAt
      ? audienceMembers.lastAlertConfirmedAt
      : drizzleSql<Date | null>`NULL::timestamp`.as('last_alert_confirmed_at'),
  };
}

/**
 * Map a single segment filter ID to its drizzle condition.
 */
function segmentToCondition(
  segment: string,
  columns: AudienceMemberColumnAvailability = FALLBACK_AUDIENCE_MEMBER_COLUMN_AVAILABILITY
) {
  switch (segment) {
    case 'highIntent':
      return eq(audienceMembers.intentLevel, 'high');
    case 'returning':
      return gt(audienceMembers.visits, 1);
    case 'frequent':
      return gte(audienceMembers.visits, 3);
    case 'recent24h':
      return gt(
        audienceMembers.lastSeenAt,
        drizzleSql`NOW() - INTERVAL '24 hours'`
      );
    case 'alertsOn':
      if (!columns.hasActiveAlerts) {
        return drizzleSql<boolean>`false`;
      }
      return eq(audienceMembers.hasActiveAlerts, true);
    default:
      return null;
  }
}

export const __testing = {
  buildMemberSelectFields,
  segmentToCondition,
};

/**
 * Build segment filter condition based on multiple segment filters.
 * When multiple segments are selected, they are combined with OR logic
 * (union): selecting multiple segments shows members matching ANY of the
 * selected segments, matching the behavior in the API route.
 */
function buildSegmentFilter(
  segments: string[] | undefined,
  columns: AudienceMemberColumnAvailability
) {
  if (!segments || segments.length === 0) return drizzleSql<boolean>`true`;

  const conditions = segments
    .map(segment => segmentToCondition(segment, columns))
    .filter((c): c is NonNullable<typeof c> => c !== null);

  if (conditions.length === 0) return drizzleSql<boolean>`true`;
  if (conditions.length === 1) return conditions[0];
  return or(...conditions)!;
}

/**
 * Fetch audience members data
 */
async function fetchMembersData(
  tx: DbSessionTx,
  appUserId: string | null,
  selectedProfileId: string,
  searchParams: SearchParams,
  options: {
    includeDetails: boolean;
    memberId: string | undefined;
    viewFilter: AudienceView;
    segmentFilter?: string[];
    columns: AudienceMemberColumnAvailability;
  }
): Promise<
  Omit<AudienceServerData, 'view' | 'subscriberCount' | 'totalAudienceCount'>
> {
  const { includeDetails, memberId, viewFilter, segmentFilter, columns } =
    options;
  const safe = parseMemberQueryParams(searchParams);
  const sortColumn = MEMBER_SORT_COLUMNS[safe.sort];
  const orderFn = safe.direction === 'asc' ? asc : desc;

  const ownershipFilter = buildOwnershipFilter(appUserId);
  const memberIdFilter = buildMemberIdFilter(memberId);
  let typeCondition: SQL<boolean>;
  if (viewFilter === 'anonymous') {
    typeCondition = eq(audienceMembers.type, 'anonymous') as SQL<boolean>;
  } else if (viewFilter === 'identified') {
    typeCondition = ne(audienceMembers.type, 'anonymous') as SQL<boolean>;
  } else {
    typeCondition = drizzleSql<boolean>`true`;
  }
  const segmentCondition = buildSegmentFilter(segmentFilter, columns);

  // Keyset cursor WHERE clause — avoids full-table OFFSET scan (JOV-1254).
  let cursorCondition: SQL<unknown> = drizzleSql`true`;
  if (safe.cursor) {
    const decoded = decodeCursor(safe.cursor);
    if (decoded) {
      const { v: cursorSortVal, id: cursorId } = decoded;
      cursorCondition = buildCursorCondition(
        safe.direction,
        sortColumn,
        audienceMembers.id,
        cursorSortVal,
        cursorId
      );
    }
  }

  const whereClause = and(
    ownershipFilter,
    eq(audienceMembers.creatorProfileId, selectedProfileId),
    memberIdFilter,
    typeCondition,
    segmentCondition,
    cursorCondition
  );

  // Pre-aggregate click events per audience member in a single pass,
  // avoiding per-row correlated subqueries (O(N) → O(1) subquery).
  const clickAgg = buildClickAggSubquery(tx, selectedProfileId);

  const baseQuery = tx
    .select(buildMemberSelectFields(includeDetails, clickAgg, columns))
    .from(audienceMembers)
    .innerJoin(
      creatorProfiles,
      eq(audienceMembers.creatorProfileId, creatorProfiles.id)
    )
    .innerJoin(users, eq(creatorProfiles.userId, users.id))
    .leftJoin(
      tipAudience,
      and(
        eq(tipAudience.profileId, audienceMembers.creatorProfileId),
        eq(tipAudience.email, audienceMembers.email)
      )
    )
    .leftJoin(clickAgg, eq(clickAgg.audienceMemberId, audienceMembers.id))
    .where(whereClause);

  // Fetch pageSize+1 to detect hasMore without COUNT(*) (JOV-1260).
  const rawRows = await baseQuery
    .orderBy(orderFn(sortColumn), orderFn(audienceMembers.id))
    .limit(safe.pageSize + 1);

  const hasMore = rawRows.length > safe.pageSize;
  const rows = hasMore ? rawRows.slice(0, safe.pageSize) : rawRows;

  // Build next-page cursor from the last returned row.
  let nextCursor: string | null = null;
  if (hasMore && rows.length > 0) {
    const lastRow = rows.at(-1);
    if (lastRow) {
      const rawSortVal = lastRow.lastSeenAt;
      const sortValStr =
        rawSortVal instanceof Date
          ? rawSortVal.toISOString()
          : String(rawSortVal ?? '');
      nextCursor = encodeCursor(sortValStr, lastRow.id);
    }
  }

  // Contact details are redacted per request in getAudienceServerData, outside
  // the 5-minute cache, so a revoked share never outlives the revocation.
  return {
    mode: 'members',
    rows: rows.map(transformMemberRow),
    total: null,
    page: safe.page,
    pageSize: safe.pageSize,
    sort: safe.sort,
    direction: safe.direction,
    nextCursor,
    hasMore,
  };
}

/**
 * Fetch subscribers data
 */
async function _fetchSubscribersData(
  tx: DbSessionTx,
  appUserId: string | null,
  selectedProfileId: string,
  searchParams: SearchParams
): Promise<
  Omit<AudienceServerData, 'view' | 'subscriberCount' | 'totalAudienceCount'>
> {
  const parsed = subscriberQuerySchema.safeParse({
    cursor: searchParams.cursor,
    page: searchParams.page,
    pageSize: searchParams.pageSize,
    sort: searchParams.sort ?? undefined,
    direction: searchParams.direction ?? undefined,
  });

  const safe = parsed.success
    ? parsed.data
    : {
        cursor: undefined,
        page: 1,
        pageSize: 10,
        sort: DEFAULT_SUBSCRIBER_SORT,
        direction: 'desc' as const,
      };
  const SUBSCRIBER_SORT_COLUMN_SQL = {
    country: 'ns.country_code',
    createdAt: 'ns.created_at',
  } as const;

  const sortColSql =
    SUBSCRIBER_SORT_COLUMN_SQL[
      safe.sort as keyof typeof SUBSCRIBER_SORT_COLUMN_SQL
    ] ?? 'ns.created_at';
  const dir = safe.direction === 'asc' ? drizzleSql`ASC` : drizzleSql`DESC`;

  // Ownership JOIN condition: when appUserId is available, verify the profile
  // belongs to the authenticated user via the users → creatorProfiles chain.
  const ownershipJoinFetch = appUserId
    ? drizzleSql`AND u.id = ${appUserId}`
    : drizzleSql``;

  // Keyset cursor clause for subscribers (JOV-1261).
  // Subscribers sort by (created_at, id) composite key for stable ordering.
  let cursorClause = drizzleSql``;
  if (safe.cursor) {
    const decoded = decodeCursor(safe.cursor);
    if (decoded) {
      const cursorCreatedAt = decoded.v;
      const cursorId = decoded.id;
      if (safe.direction === 'desc') {
        cursorClause = drizzleSql`
          AND (ns.created_at < ${cursorCreatedAt}::timestamptz
               OR (ns.created_at = ${cursorCreatedAt}::timestamptz AND ns.id < ${cursorId}))
        `;
      } else {
        cursorClause = drizzleSql`
          AND (ns.created_at > ${cursorCreatedAt}::timestamptz
               OR (ns.created_at = ${cursorCreatedAt}::timestamptz AND ns.id > ${cursorId}))
        `;
      }
    }
  }

  // Fetch pageSize+1 to detect hasMore without COUNT(*) (JOV-1261).
  const fetchLimit = safe.pageSize + 1;

  // Deduplicate by contact: keep the most recent subscription per unique
  // phone/email using DISTINCT ON. The inner query must ORDER BY the distinct
  // key first; the outer query then applies the user-requested sort + pagination.
  const rowsResult = await tx.execute(drizzleSql`
    SELECT ns.id, ns.email, ns.phone,
           ns.country_code AS "countryCode",
           ns.created_at  AS "createdAt",
           ns.channel,
           ns.name,
           ns.birthday,
           ns.artist_email_opt_in_at AS "artistEmailOptInAt",
           ns.artist_email_opt_out_at AS "artistEmailOptOutAt",
           ns.settings
    FROM (
      SELECT DISTINCT ON (COALESCE(ns_inner.phone, ns_inner.email))
        ns_inner.id,
        ns_inner.email,
        ns_inner.phone,
        ns_inner.country_code,
        ns_inner.created_at,
        ns_inner.channel,
        ns_inner.name,
        ns_inner.birthday,
        ns_inner.artist_email_opt_in_at,
        ns_inner.artist_email_opt_out_at,
        cp.settings
      FROM notification_subscriptions ns_inner
      INNER JOIN creator_profiles cp ON ns_inner.creator_profile_id = cp.id
      INNER JOIN users u             ON cp.user_id = u.id
      WHERE ns_inner.creator_profile_id = ${selectedProfileId}
      ${ownershipJoinFetch}
      ORDER BY COALESCE(ns_inner.phone, ns_inner.email), ns_inner.created_at DESC
    ) ns
    WHERE true ${cursorClause}
    ORDER BY ${drizzleSql.raw(sortColSql)} ${dir}, ns.id ${dir}
    LIMIT ${fetchLimit}
  `);

  const allRows = rowsResult.rows as Array<{
    id: string;
    email: string | null;
    phone: string | null;
    countryCode: string | null;
    createdAt: Date | string;
    channel: string;
    name: string | null;
    birthday: string | null;
    artistEmailOptInAt: Date | string | null;
    artistEmailOptOutAt: Date | string | null;
    settings: Record<string, unknown> | null;
  }>;

  const hasMore = allRows.length > safe.pageSize;
  const rows = hasMore ? allRows.slice(0, safe.pageSize) : allRows;

  // Build next-page cursor from the last returned row.
  let nextCursor: string | null = null;
  if (hasMore && rows.length > 0) {
    const lastRow = rows.at(-1);
    if (lastRow) {
      const sortValStr = toISOStringOrNull(lastRow.createdAt) ?? '';
      nextCursor = encodeCursor(sortValStr, lastRow.id);
    }
  }

  const normalizedRows: AudienceServerRow[] = rows.map(subscriber => {
    const country = subscriber.countryCode;
    const locationLabel = country ? formatCountryLabel(country) : 'Unknown';
    const createdAt = toISOStringOrNull(subscriber.createdAt);
    const type = subscriber.channel === 'email' ? 'email' : 'sms';
    const artistEmailState = buildArtistEmailState(
      isArtistEmailOptedIn(
        subscriber.artistEmailOptInAt,
        subscriber.artistEmailOptOutAt
      ),
      readArtistEmailReadyFromSettings(subscriber.settings)
    );
    const displayName =
      subscriber.name?.trim() ||
      (type === 'email' ? 'Email Subscriber' : 'SMS Subscriber');

    return {
      id: subscriber.id,
      type,
      displayName,
      birthday: subscriber.birthday,
      locationLabel,
      geoCity: null,
      geoCountry: country,
      visits: 1,
      engagementScore: 1,
      intentLevel: 'medium',
      latestActions: [],
      referrerHistory: [],
      utmParams: {},
      // Raw here; redacted by applyShareGate below (per person, latest revocation wins).
      email: subscriber.email,
      phone: subscriber.phone,
      jovieEmailSubscribed: type === 'email',
      artistEmailOptedIn: artistEmailState.optedIn,
      artistEmailPendingProvider: artistEmailState.pendingProvider,
      emailVisibleToArtist: false,
      spotifyConnected: false,
      purchaseCount: 0,
      tipAmountTotalCents: 0,
      tipCount: 0,
      ltvStreamingClicks: 0,
      ltvTipClickValueCents: 0,
      ltvMerchSalesCents: 0,
      ltvTicketSalesCents: 0,
      tags: [],
      deviceType: null,
      lastSeenAt: createdAt,
    };
  });

  return {
    mode: 'subscribers',
    // Raw (cached); the share gate runs per request in getAudienceServerData.
    rows: normalizedRows,
    total: null,
    page: safe.page,
    pageSize: safe.pageSize,
    sort: safe.sort,
    direction: safe.direction,
    nextCursor,
    hasMore,
  };
}

function buildEmptyAudienceData(
  mode: AudienceMode,
  view: AudienceView
): AudienceServerData {
  return {
    mode,
    view,
    rows: [],
    total: null,
    page: 1,
    pageSize: 10,
    sort: DEFAULT_MEMBER_SORT,
    direction: 'desc',
    nextCursor: null,
    hasMore: false,
    subscriberCount: null,
    totalAudienceCount: null,
  };
}

function buildDataPromise(
  tx: DbSessionTx,
  appUserId: string,
  selectedProfileId: string,
  view: AudienceView,
  searchParams: SearchParams,
  options: {
    includeDetails: boolean;
    memberId?: string;
    segments?: string[];
    columns: AudienceMemberColumnAvailability;
  }
) {
  return fetchMembersData(tx, appUserId, selectedProfileId, searchParams, {
    includeDetails: options.includeDetails,
    memberId: options.memberId,
    viewFilter: view,
    segmentFilter: options.segments,
    columns: options.columns,
  });
}

/**
 * Inner fetch function that runs inside withDbSessionTx.
 * Separated from getAudienceServerData so unstable_cache can wrap it
 * with the already authenticated app user ID, without reading request headers.
 */
async function fetchAudienceData(
  userId: string,
  selectedProfileId: string,
  searchParams: SearchParams,
  includeDetails: boolean,
  memberId: string | undefined,
  view: AudienceView,
  segments: string[] | undefined
): Promise<AudienceServerData> {
  const columns = await getAudienceMemberColumnAvailability();

  return await withDbSessionTx(
    async (tx, appUserId) => {
      const data = await buildDataPromise(
        tx,
        appUserId,
        selectedProfileId,
        view,
        searchParams,
        { includeDetails, memberId, segments, columns }
      );

      // Exact subscriber/audience counts are omitted per JOV-1262 —
      // running COUNT(*) on every page load adds avoidable DB overhead.
      // Clients use hasMore/nextCursor for pagination state instead.
      return {
        ...data,
        view,
        subscriberCount: null,
        totalAudienceCount: null,
      };
    },
    { clerkUserId: userId }
  );
}

export async function getAudienceServerData(params: {
  userId: string;
  selectedProfileId: string | null;
  searchParams: SearchParams;
  includeDetails?: boolean;
  memberId?: string;
  view?: AudienceView;
  segments?: string[];
}): Promise<AudienceServerData> {
  const {
    userId,
    selectedProfileId,
    searchParams,
    includeDetails = false,
    memberId,
    view = 'all',
    segments,
  } = params;

  // Map view to internal mode
  const mode: AudienceMode = 'members';

  if (!selectedProfileId) {
    return buildEmptyAudienceData(mode, view);
  }

  // Build a stable cache key from all query parameters.
  // Segments are sorted to ensure consistent key regardless of URL order.
  const segmentsKey = segments
    ? [...segments].sort((a, b) => a.localeCompare(b)).join(',')
    : '';
  const sp = (key: string): string => {
    const v = searchParams[key];
    return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
  };
  const cacheKeyParts: string[] = [
    'audience-data-v2',
    userId,
    selectedProfileId,
    view,
    includeDetails ? 'details' : 'summary',
    memberId ?? '',
    sp('sort'),
    sp('direction'),
    sp('page'),
    sp('pageSize'),
    sp('cursor'),
    segmentsKey,
  ];

  // Bounded waits (JOV-8791 / resilience.spec.ts): a wedged read must reject
  // so the route renders its error state, never park the document on the
  // loading skeleton forever (matrix run 41165879189 — chromium shard 4 sat
  // on AppShellSkeleton past the observation window).
  const cached = await withTimeout(
    unstable_cache(
      () =>
        fetchAudienceData(
          userId,
          selectedProfileId,
          searchParams,
          includeDetails,
          memberId,
          view,
          segments
        ),
      cacheKeyParts,
      {
        revalidate: CACHE_TTL.MEDIUM, // 300 seconds (5 minutes)
        tags: [
          CACHE_TAGS.AUDIENCE_DATA,
          createAudienceDataTag(selectedProfileId),
        ],
      }
    )(),
    { timeoutMs: 10_000, context: 'Audience data read' }
  );

  // Level-2 gate for BOTH modes, evaluated fresh on every request after the
  // cache (never cached), so a revoked share disappears immediately.
  const gatedRows = await withTimeout(
    withDbSessionTx(
      async tx => {
        const keys = await loadSharedContactKeys(
          tx,
          selectedProfileId,
          cached.rows
        );
        const gated = applyShareGate(cached.rows, keys);
        if (cached.mode !== 'subscribers') return gated;
        // Names and birthdays are gated with the contact for subscribers.
        return gated.map(row =>
          row.emailVisibleToArtist
            ? row
            : {
                ...row,
                displayName:
                  row.type === 'email' ? 'Email Subscriber' : 'SMS Subscriber',
                birthday: null,
              }
        );
      },
      { clerkUserId: userId }
    ),
    { timeoutMs: 10_000, context: 'Audience share gate' }
  );
  return { ...cached, rows: gatedRows };
}

export function getAudienceUrlSearchParams(searchParams: SearchParams) {
  const getOne = (key: string): string | undefined => {
    const value = searchParams[key];
    if (Array.isArray(value)) return value[0];
    return value;
  };

  return {
    sort: getOne('sort'),
    direction: getOne('direction'),
    page: getOne('page'),
    pageSize: getOne('pageSize'),
  };
}

const OVERVIEW_MS_PER_DAY = 86_400_000;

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
  const recentSince = new Date(
    nowMs - AUDIENCE_RECENT_DAYS * OVERVIEW_MS_PER_DAY
  );
  const growthSince = new Date(
    nowMs - (AUDIENCE_GROWTH_DAYS - 1) * OVERVIEW_MS_PER_DAY
  );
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
