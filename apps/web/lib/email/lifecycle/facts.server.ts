import 'server-only';
import {
  and,
  count,
  desc,
  sql as drizzleSql,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  min,
  or,
} from 'drizzle-orm';
import { externalAccountSql } from '@/lib/accounts/internal-account';
import {
  isRecordBlockingPublication,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import { db } from '@/lib/db';
import {
  notificationSubscriptions as fans,
  audienceMembers as members,
  clickEvents as taps,
  audienceActions as visits,
} from '@/lib/db/schema/analytics';
import { users as u } from '@/lib/db/schema/auth';
import { discogReleases as releases } from '@/lib/db/schema/content';
import { feedbackItems as feedback } from '@/lib/db/schema/feedback';
import { ovieOperatingKv as kv } from '@/lib/db/schema/ovie';
import { creatorProfiles as p } from '@/lib/db/schema/profiles';
import { recipientPreferences as prefs } from '@/lib/db/schema/recipient-preferences';
import { waitlistEntries as w } from '@/lib/db/schema/waitlist';
import { isEmailSuppressed } from '@/lib/notifications/suppression';
import { liveCode, recipientAllowed, selectedArtist } from './recipient';
import type { Facts } from './rules';

const day = 86400000;
export const checkoutPrefix = 'lifecycle:checkout:';
const owned = and(eq(u.activeProfileId, p.id), eq(u.id, p.userId));
const checkoutKey = eq(kv.key, drizzleSql`${checkoutPrefix} || ${u.id}::text`);
const eligible = and(
  isNull(u.deletedAt),
  eq(u.isAdmin, false),
  externalAccountSql(),
  inArray(u.userStatus, [
    'onboarding_incomplete',
    'profile_claimed',
    'active',
    'waitlist_approved',
  ])
);
export async function candidates(now: Date) {
  const recent = new Date(+now - 15 * day);
  return db
    .select({ userId: u.id })
    .from(u)
    .leftJoin(p, owned)
    .leftJoin(kv, checkoutKey)
    .where(
      and(
        eligible,
        or(
          gte(u.createdAt, recent),
          gte(p.onboardingCompletedAt, recent),
          gte(p.claimedAt, recent),
          gte(kv.updatedAt, new Date(+now - 3 * day)),
          gte(p.updatedAt, recent)
        )
      )
    );
}

async function metrics(profileId: string, start: number, now: number) {
  const since = new Date(start);
  const end = new Date(Math.min(now, start + 7 * day));
  // /api/audience/visit excludes self visits. Also exclude velocity bots.
  const sources = await db
    .select({ label: visits.sourceLabel, total: count() })
    .from(visits)
    .innerJoin(members, eq(visits.audienceMemberId, members.id))
    .where(
      and(
        eq(visits.creatorProfileId, profileId),
        eq(visits.eventType, 'profile_visited'),
        gte(visits.timestamp, since),
        lt(visits.timestamp, end),
        drizzleSql`not coalesce(${members.tags} ? 'bot', false)`
      )
    )
    .groupBy(visits.sourceLabel);
  const totals = new Map<string, number>();
  let total = 0;
  for (const { label, total: n } of sources) {
    total += n;
    const host =
      label
        ?.trim()
        .toLowerCase()
        .replace(/^(www|m|l)\./, '')
        .replace(/\.com$/, '') ?? '';
    const name = /^[a-z0-9._-]{1,60}$/u.test(host)
      ? host.charAt(0).toUpperCase() + host.slice(1)
      : '';
    totals.set(name, (totals.get(name) ?? 0) + n);
  }
  const [first, second] = [...totals].sort((a, b) => b[1] - a[1]);
  const [clicks] = await db
    .select({ total: count() })
    .from(taps)
    .where(
      and(
        eq(taps.creatorProfileId, profileId),
        eq(taps.linkType, 'listen'),
        eq(taps.isBot, false),
        gte(taps.createdAt, since),
        lt(taps.createdAt, end)
      )
    );
  return {
    visits: total,
    taps: clicks?.total ?? 0,
    source: first && first[1] !== second?.[1] ? first[0] : null,
  };
}

async function newest(profileId: string, now: Date) {
  const [r] = await db
    .select({
      title: releases.title,
      date: releases.releaseDate,
      artwork: releases.artworkUrl,
      meta: releases.metadata,
    })
    .from(releases)
    .where(
      and(
        eq(releases.creatorProfileId, profileId),
        isNull(releases.deletedAt),
        eq(releases.status, 'released'),
        lt(releases.releaseDate, now)
      )
    )
    .orderBy(desc(releases.releaseDate))
    .limit(1);
  if (!r) return;
  const artists = r.meta?.spotifyArtists;
  const artistIds = Array.isArray(artists)
    ? artists.flatMap(a => (typeof a?.id === 'string' ? [a.id] : []))
    : [];
  return {
    title: r.title,
    date: r.date,
    artwork: r.artwork,
    artistIds,
    precision: r.meta?.releaseDatePrecision,
  };
}

export async function loadFacts(
  target: { userId: string } | { profileId: string },
  now: Date
): Promise<Facts | null> {
  const [row] = await db
    .select({
      userId: u.id,
      entryId: u.waitlistEntryId,
      name: u.name,
      email: u.email,
      started: u.createdAt,
      welcome: u.founderWelcomeSentAt,
      suppressed: u.outboundSuppressedAt,
      paid: u.isPro,
      plan: u.plan,
      subscription: u.stripeSubscriptionId,
      converted: u.trialConvertedAt,
      profileId: p.id,
      claimed: p.claimedAt,
      finished: p.onboardingCompletedAt,
      settings: p.settings,
      artistId: p.spotifyId,
      handle: p.usernameNormalized,
      public: p.isPublic,
      optOut: p.marketingOptOut,
      ua: p.claimedUserAgent,
      zone: prefs.timezone,
      checkout: kv.value,
      picked: w.spotifyUrl,
      fullName: w.fullName,
    })
    .from(u)
    .leftJoin(p, owned)
    .leftJoin(w, eq(w.id, u.waitlistEntryId))
    .leftJoin(prefs, eq(u.betterAuthUserId, prefs.betterAuthUserId))
    .leftJoin(kv, checkoutKey)
    .where(
      and(
        eligible,
        'userId' in target
          ? eq(u.id, target.userId)
          : eq(p.id, target.profileId)
      )
    )
    .limit(1);
  if (!row?.email || !recipientAllowed(row)) return null;
  const artistId = selectedArtist(row.artistId, row.settings);
  const check = readClaimVerification(row.settings);
  const finished = row.finished?.getTime();
  const live = !!(
    row.public &&
    finished &&
    !isRecordBlockingPublication(check)
  );
  const published = live
    ? Math.max(
        finished ?? 0,
        row.claimed?.getTime() ?? 0,
        check?.proofOnly
          ? Date.parse(check.verifiedAt ?? check.decidedAt ?? '') || 0
          : 0
      )
    : undefined;
  const checkout = row.checkout as { at: number; price?: string } | null;
  const [contact, release, stats, subscriptions, suppression] =
    await Promise.all([
      db
        .select({ source: feedback.source, status: feedback.status })
        .from(feedback)
        .where(
          and(
            or(
              eq(feedback.userId, row.userId),
              drizzleSql`lower(${feedback.context} #>> '{customerVoice,replyTo}') = lower(${row.email})`
            ),
            drizzleSql`${feedback.source} like 'customer_voice_%'`
          )
        ),
      row.profileId ? newest(row.profileId, now) : undefined,
      published && row.profileId
        ? metrics(row.profileId, published, +now)
        : { visits: 0, taps: 0 },
      row.profileId
        ? db
            .select({
              first: min(fans.confirmedAt),
              total: drizzleSql<number>`count(*) filter (where ${fans.confirmedAt} >= ${new Date(published ?? 0).toISOString()}::timestamp and ${fans.confirmedAt} < ${new Date((published ?? 0) + 7 * day).toISOString()}::timestamp)::int`,
            })
            .from(fans)
            .where(
              and(
                eq(fans.creatorProfileId, row.profileId),
                lt(fans.confirmedAt, now),
                drizzleSql`coalesce(${fans.source},'') not in ('import','imported','csv','manual')`
              )
            )
        : [],
      isEmailSuppressed(row.email),
    ]);
  return {
    ...stats,
    userId: row.userId,
    email: row.email,
    name: row.fullName ?? row.name,
    entryId: row.entryId,
    profileId: row.profileId ?? '',
    artistId,
    handle: row.handle ?? '',
    zone: row.zone,
    started: +row.started,
    finished,
    published,
    live,
    release,
    paid: !!(
      row.subscription ||
      row.converted ||
      row.paid ||
      row.plan === 'pro' ||
      row.plan === 'max' ||
      check?.paidAt
    ),
    code: liveCode(check, artistId, now),
    firstFan: subscriptions[0]?.first?.getTime(),
    fans: subscriptions[0]?.total ?? 0,
    checkout: checkout?.at,
    price: checkout?.price,
    welcomed: !!row.welcome,
    suppressed: suppression.suppressed,
    replied: contact.some(c =>
      [
        'customer_voice_email',
        'customer_voice_waitlist_reply',
        'customer_voice_sms',
      ].includes(c.source)
    ),
    support: contact.some(c => c.status === 'pending'),
  };
}
