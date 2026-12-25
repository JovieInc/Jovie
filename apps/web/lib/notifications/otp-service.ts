/**
 * Shared OTP Email Service
 *
 * Provides reusable OTP request/verify functions for any email-gated flow
 * (notification subscriptions, promo downloads, etc.).
 *
 * The existing subscribeToNotificationsDomain() in domain.ts has its own
 * inline OTP logic with analytics/CAPI/channel routing. This service is
 * used by new flows (promo downloads) and the existing flow should be
 * refactored to use it in a future PR.
 */

import { and, sql as drizzleSql, eq, gt, lt } from 'drizzle-orm';
import { fanSignupQuery } from '@/lib/audience/fan-identity';
import { type DbOrTransaction, db } from '@/lib/db';
import {
  audienceActions,
  type FanNotificationPreferences,
  notificationSubscriptions,
} from '@/lib/db/schema/analytics';
import { captureError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  buildEmailOtpExpiry,
  generateEmailOtpCode,
  hashEmailOtp,
  isValidEmailOtpFormat,
} from '@/lib/notifications/email-otp';
import { isEmailSuppressed } from '@/lib/notifications/suppression';
import { normalizeSubscriptionEmail } from '@/lib/notifications/validation';

// ─── Types ───────────────────────────────────────────────────────────

export interface OtpRequestParams {
  email: string;
  creatorProfileId: string;
  source: string;
  /** Preferences to merge into the subscription (e.g., { promo: true }) */
  preferencesMerge?: Partial<FanNotificationPreferences>;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** Geo data (already decoded, not URL-encoded) */
  geo?: { country?: string | null; city?: string | null };
}

export interface OtpRequestResult {
  success: true;
  /** Whether OTP was actually sent (false if honeypot detected) */
  otpSent: boolean;
}

export interface OtpVerifyParams {
  email: string;
  creatorProfileId: string;
  code: string;
}

export interface OtpVerifyResult {
  success: true;
  subscriptionId: string;
}

export interface OtpError {
  success: false;
  error: string;
  status: number;
}

// ─── OTP Request ─────────────────────────────────────────────────────

/**
 * Request an email OTP for a gated flow. Normalizes email, checks
 * suppression, upserts the notification subscription, generates OTP,
 * and returns success. The caller is responsible for sending the OTP
 * email (to allow flow-specific templates).
 */
export async function requestEmailOtp(
  params: OtpRequestParams
): Promise<
  (OtpRequestResult & { otpCode: string; normalizedEmail: string }) | OtpError
> {
  const normalizedEmail = normalizeSubscriptionEmail(params.email);
  if (!normalizedEmail) {
    return { success: false, error: 'Invalid email address', status: 400 };
  }

  // Check suppression
  const suppression = await isEmailSuppressed(normalizedEmail);
  if (suppression.suppressed) {
    return {
      success: false,
      error:
        'This email cannot receive messages. Please try a different email address.',
      status: 400,
    };
  }

  // Generate OTP
  const otpCode = generateEmailOtpCode();
  const otpHash = hashEmailOtp(otpCode);
  const otpExpiresAt = buildEmailOtpExpiry();
  const now = new Date();

  // Build preferences: merge caller's preferences with defaults
  const defaultPreferences: FanNotificationPreferences = {
    releasePreview: true,
    releaseDay: true,
    newMusic: true,
    tourDates: true,
    merch: true,
    general: true,
  };

  // Check if subscription already exists to merge preferences
  const [existing] = await db
    .select({
      id: notificationSubscriptions.id,
      preferences: notificationSubscriptions.preferences,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, params.creatorProfileId),
        eq(notificationSubscriptions.channel, 'email'),
        eq(notificationSubscriptions.email, normalizedEmail)
      )
    )
    .limit(1);

  const mergedPreferences: FanNotificationPreferences = {
    ...(existing?.preferences ?? defaultPreferences),
    ...params.preferencesMerge,
  };

  // Upsert subscription
  await db
    .insert(notificationSubscriptions)
    .values({
      creatorProfileId: params.creatorProfileId,
      channel: 'email',
      email: normalizedEmail,
      countryCode: params.geo?.country?.slice(0, 2).toUpperCase() ?? null,
      city: params.geo?.city ?? null,
      ipAddress: params.ipAddress ?? null,
      source: params.source,
      preferences: mergedPreferences,
      confirmedAt: null,
      emailOtpHash: otpHash,
      emailOtpExpiresAt: otpExpiresAt,
      emailOtpLastSentAt: now,
      emailOtpAttempts: 0,
    })
    .onConflictDoUpdate({
      target: [
        notificationSubscriptions.creatorProfileId,
        notificationSubscriptions.email,
      ],
      set: {
        preferences: mergedPreferences,
        ipAddress: params.ipAddress ?? null,
        source: params.source,
        emailOtpHash: otpHash,
        emailOtpExpiresAt: otpExpiresAt,
        emailOtpLastSentAt: now,
        emailOtpAttempts: 0,
      },
    });

  return { success: true, otpSent: true, otpCode, normalizedEmail };
}

// ─── OTP Attempts ─────────────────────────────────────────────────────

/** Wrong guesses allowed per sent code (10^6 codes, 10 minute TTL). */
export const EMAIL_OTP_MAX_ATTEMPTS = 5;

interface CurrentEmailOtp {
  /** Subscription row id. */
  readonly id: string;
  /** The code hash read with the row; ties every write to that exact code. */
  readonly emailOtpHash: string;
}

// Transactional OTP writes, not analytics aggregates (metrics-layer guard).
const otpColumns = notificationSubscriptions;

function isCurrentCode(otp: CurrentEmailOtp) {
  return and(
    eq(otpColumns.id, otp.id),
    eq(otpColumns.emailOtpHash, otp.emailOtpHash)
  );
}

/**
 * Spend one verification attempt atomically, before comparing the code.
 * Returns false when the code is expired, replaced, or out of attempts.
 *
 * Never write back `attempts + 1` from a value read earlier: concurrent
 * guesses all read the same count and the cap stops holding
 * (tests/unit/security/credential-attempt-counters.test.ts).
 */
export async function spendEmailOtpAttempt(
  otp: CurrentEmailOtp,
  now: Date
): Promise<boolean> {
  const [spent] = await db
    .update(otpColumns)
    .set({
      emailOtpAttempts: drizzleSql`${otpColumns.emailOtpAttempts} + 1`,
    })
    .where(
      and(
        isCurrentCode(otp),
        gt(otpColumns.emailOtpExpiresAt, now),
        lt(otpColumns.emailOtpAttempts, EMAIL_OTP_MAX_ATTEMPTS)
      )
    )
    .returning({ id: otpColumns.id });
  return Boolean(spent);
}

/**
 * Confirm the subscription and consume exactly this code. Returns false when
 * a concurrent request already consumed it or a new code replaced it.
 */
export async function consumeEmailOtp(
  otp: CurrentEmailOtp,
  now: Date
): Promise<boolean> {
  const [consumed] = await db
    .update(otpColumns)
    .set({
      confirmedAt: now,
      confirmationToken: null,
      emailOtpHash: null,
      emailOtpExpiresAt: null,
      emailOtpAttempts: 0,
    })
    .where(isCurrentCode(otp))
    .returning({ id: otpColumns.id });
  return Boolean(consumed);
}

// ─── OTP Verify ──────────────────────────────────────────────────────

/**
 * Verify an email OTP code. Checks the hash, expiry, and attempt count.
 * On success, confirms the subscription and returns the subscription ID.
 */
export async function verifyEmailOtp(
  params: OtpVerifyParams
): Promise<OtpVerifyResult | OtpError> {
  const normalizedEmail = normalizeSubscriptionEmail(params.email);
  if (!normalizedEmail || !isValidEmailOtpFormat(params.code)) {
    return { success: false, error: 'Invalid verification code', status: 400 };
  }

  const [subscription] = await db
    .select({
      id: notificationSubscriptions.id,
      emailOtpHash: notificationSubscriptions.emailOtpHash,
      emailOtpExpiresAt: notificationSubscriptions.emailOtpExpiresAt,
      emailOtpAttempts: notificationSubscriptions.emailOtpAttempts,
      confirmedAt: notificationSubscriptions.confirmedAt,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, params.creatorProfileId),
        eq(notificationSubscriptions.channel, 'email'),
        eq(notificationSubscriptions.email, normalizedEmail)
      )
    )
    .limit(1);

  if (!subscription) {
    return { success: false, error: 'Invalid verification code', status: 400 };
  }

  // A confirmed subscription still proves ownership with the current code:
  // request-otp always issues one, and otherwise anyone who knows a confirmed
  // fan's address could unlock downloads with any 6 digits.

  const now = new Date();

  // Check expiry
  if (
    !subscription.emailOtpHash ||
    !subscription.emailOtpExpiresAt ||
    now > subscription.emailOtpExpiresAt
  ) {
    return {
      success: false,
      error: 'Code expired. Request a new code.',
      status: 400,
    };
  }

  const tooManyAttempts = {
    success: false,
    error: 'Too many attempts. Request a new code.',
    status: 429,
  } as const;
  if ((subscription.emailOtpAttempts ?? 0) >= EMAIL_OTP_MAX_ATTEMPTS) {
    return tooManyAttempts;
  }

  const currentOtp = {
    id: subscription.id,
    emailOtpHash: subscription.emailOtpHash,
  };
  if (!(await spendEmailOtpAttempt(currentOtp, now))) return tooManyAttempts;

  if (hashEmailOtp(params.code) !== subscription.emailOtpHash) {
    return { success: false, error: 'Invalid verification code', status: 400 };
  }

  if (!(await consumeEmailOtp(currentOtp, now))) {
    return { success: false, error: 'Invalid verification code', status: 400 };
  }

  return { success: true, subscriptionId: subscription.id };
}

// ─── Audience Upsert ─────────────────────────────────────────────────

/**
 * Best-effort audience member upsert for engagement tracking.
 * Logs errors but never throws — analytics should not block the user flow.
 */
export async function upsertPromoAudienceMember(
  creatorProfileId: string,
  email: string,
  _ipAddress: string | null,
  _userAgent: string | null,
  key: string | null = null
): Promise<void> {
  try {
    await withSystemIngestionSession(async tx => {
      await tx.execute(
        fanSignupQuery(creatorProfileId, { email, promo: true })
      );
      await linkFanBrowser(tx, creatorProfileId, { email, promo: true }, key);
    });
  } catch (error) {
    captureError('Promo audience member upsert failed (best-effort)', error);
  }
}

// Run after the insert, so a concurrent winner is visible in a fresh statement.
// A shared browser stays anonymous even when two signups arrive together.
export async function linkFanBrowser(
  tx: Pick<DbOrTransaction, 'execute'>,
  artist: string,
  contact: { email: string; promo?: boolean } | { phone: string },
  key: string | null
) {
  if (!key) return;
  const match =
    'email' in contact
      ? drizzleSql`lower(trim(email)) = ${contact.email.trim().toLowerCase()}`
      : drizzleSql`phone = ${contact.phone}`;
  const promo = 'promo' in contact && contact.promo;
  // Use the existing per-member action key for idempotency. The composite
  // foreign key also enforces that the action belongs to this artist.
  const columns = [
    audienceActions.creatorProfileId,
    audienceActions.audienceMemberId,
    audienceActions.legacyKey,
    audienceActions.label,
    audienceActions.eventType,
    audienceActions.confidence,
    audienceActions.timestamp,
  ].map(column => drizzleSql.identifier(column.name));
  await tx.execute(drizzleSql`
    INSERT INTO ${audienceActions} (${drizzleSql.join(columns, drizzleSql`, `)})
    SELECT ${artist}, min(id::text)::uuid, ${`signup:${key}`},
      ${promo ? 'Requested a download' : 'Signed up'},
      ${promo ? 'content_checked_out' : 'subscription_created'}, 'observed', now()
    FROM audience_members WHERE creator_profile_id=${artist} AND ${match}
    HAVING count(*) = 1
    ON CONFLICT (audience_member_id, legacy_key) DO NOTHING
  `);
}
