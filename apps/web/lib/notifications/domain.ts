import { and, sql as drizzleSql, eq, inArray, or } from 'drizzle-orm';
import { revalidateTag } from 'next/cache';
import { createFingerprint } from '@/app/api/audience/lib/audience-utils';
import { AUDIENCE_IDENTIFIED_COOKIE, BASE_URL } from '@/constants/app';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { createAudienceDataTag } from '@/lib/cache/tags';
import { db } from '@/lib/db';
import {
  type FanNotificationPreferences,
  notificationSubscriptions,
} from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  getFanSubscriptionConfirmedEmail,
  getFanSubscriptionVerifyEmail,
} from '@/lib/email/templates/fan-subscription';
import { captureError } from '@/lib/error-tracking';
import {
  extractPayloadProps,
  inferChannel,
  trackServerError,
  trackSubscribeAttempt,
  trackSubscribeError,
  trackSubscribeSuccess,
  trackUnsubscribeAttempt,
  trackUnsubscribeError,
  trackUnsubscribeSuccess,
} from '@/lib/notifications/analytics';
import {
  buildArtistEmailState,
  isArtistEmailOptedIn,
  mergeJovieAlertPreferences,
  pickJovieAlertPreferences,
  readArtistEmailReadyFromSettings,
} from '@/lib/notifications/artist-email';
import { syncAudienceAlertState } from '@/lib/notifications/audience-alert-state';
import {
  buildEmailOtpExpiry,
  generateFanCaptureEmailOtpCode,
  hashEmailOtp,
  isValidEmailOtpFormat,
} from '@/lib/notifications/email-otp';
import { isFanSmsAvailable } from '@/lib/notifications/fan-sms.server';
import {
  generateSubscriptionManagementToken,
  verifySubscriptionManagementToken,
} from '@/lib/notifications/management-token';
import {
  consumeEmailOtp,
  EMAIL_OTP_MAX_ATTEMPTS,
  spendEmailOtpAttempt,
} from '@/lib/notifications/otp-service';
import { updateNotificationPreferences } from '@/lib/notifications/preferences';
import {
  buildErrorResponse,
  buildInvalidRequestResponse,
  buildMissingIdentifierResponse,
  buildServerErrorResponse,
  buildSmsPendingSubscribeResponse,
  buildStatusSuccessResponse,
  buildSubscribeNotFoundError,
  buildSubscribeServerError,
  buildSubscribeSuccessResponse,
  buildSubscribeValidationError,
  buildUnsubscribeSuccessResponse,
  buildValidationErrorResponse,
  type NotificationDomainContext,
  type NotificationDomainResponse,
  type NotificationSubscribeDomainResponse,
} from '@/lib/notifications/response';
import { sendNotification } from '@/lib/notifications/service';
import {
  type ConsentSnapshot,
  getCurrentConsentSnapshot,
} from '@/lib/notifications/sms-consent';
import { isPhoneSmsSuppressed } from '@/lib/notifications/sms-suppression';
import { isEmailSuppressed } from '@/lib/notifications/suppression';
import { authorizeUnsubscribeRequest } from '@/lib/notifications/unsubscribe-authorization';
import {
  normalizeSubscriptionEmail,
  normalizeSubscriptionPhone,
} from '@/lib/notifications/validation';
import { shouldHideTestProfileFromDirectUrl } from '@/lib/profile/test-profile-policy';
import { fireSubscribeCAPIEvent } from '@/lib/tracking/fire-subscribe-event';
import { getAccountMetricCohort } from '@/lib/utils/email';
import {
  statusSchema,
  subscribeSchema,
  unsubscribeSchema,
  updateContentPreferencesSchema,
  verifyEmailOtpSchema,
} from '@/lib/validation/schemas';
import type {
  NotificationChannel,
  NotificationContactValues,
  NotificationContentPreferences,
  NotificationPreferences,
  NotificationStatusResponse,
  NotificationSubscriptionState,
  NotificationTarget,
  NotificationUnsubscribeResponse,
} from '@/types/notifications';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Matches C0 control characters (U+0000-U+001F) and DEL (U+007F) using Unicode property escapes */
const CONTROL_CHAR_REGEX = /\p{Cc}/gu;

const getHeader = (headers: Headers | undefined, key: string) =>
  headers?.get(key) ?? null;

const getForwardedIp = (headers?: Headers) =>
  getHeader(headers, 'x-forwarded-for')?.split(',')[0]?.trim() || null;

const sanitizeCity = (raw: string | null | undefined) => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replaceAll(CONTROL_CHAR_REGEX, '')
    .replaceAll(/\s+/g, ' ');
  return cleaned || null;
};

const sanitizeCountryCode = (raw: string | null | undefined) => {
  if (!raw) return null;
  const trimmed = raw.trim().slice(0, 2).toUpperCase();
  const normalized = trimmed.replaceAll(/[^A-Z]/g, '');
  return normalized.length === 2 ? normalized : null;
};

export { buildInvalidRequestResponse };

/** Validates and normalizes the contact value based on channel type. */
async function validateContactForChannel(
  channel: NotificationChannel,
  normalizedEmail: string | null,
  normalizedPhone: string | null,
  artist_id: string,
  source: string | undefined
): Promise<NotificationSubscribeDomainResponse | null> {
  if (channel === 'email' && !normalizedEmail) {
    await trackSubscribeError({
      artist_id,
      error_type: 'validation_error',
      validation_errors: ['Invalid email address'],
      source,
    });
    return buildSubscribeValidationError(
      'Please provide a valid email address'
    );
  }
  if (channel === 'sms' && !normalizedPhone) {
    await trackSubscribeError({
      artist_id,
      error_type: 'validation_error',
      validation_errors: ['Invalid phone number'],
      source,
    });
    return buildSubscribeValidationError('Please provide a valid phone number');
  }
  return null;
}

/** Returns a validation error response when an email is hard-bounced or suppressed. */
async function checkEmailSuppression(
  channel: NotificationChannel,
  normalizedEmail: string | null,
  artist_id: string,
  source: string | undefined
): Promise<NotificationSubscribeDomainResponse | null> {
  if (channel !== 'email' || !normalizedEmail) return null;
  const suppressionCheck = await isEmailSuppressed(normalizedEmail);
  if (!suppressionCheck.suppressed) return null;
  await trackSubscribeError({
    artist_id,
    error_type: 'suppressed',
    validation_errors: [
      `Email suppressed: ${suppressionCheck.reason ?? 'unknown'}`,
    ],
    source,
  });
  return buildSubscribeValidationError(
    'This email cannot receive notifications. Please try a different email address.'
  );
}

/** STOP/blocked numbers are never re-subscribed by a web form post. */
async function isSmsSubscribeSuppressed(
  channel: NotificationChannel,
  normalizedPhone: string | null,
  artist_id: string,
  source: string | undefined
): Promise<boolean> {
  if (channel !== 'sms' || !normalizedPhone) return false;
  const state = await isPhoneSmsSuppressed(normalizedPhone);
  if (!state.suppressed) return false;
  await trackSubscribeError({
    artist_id,
    error_type: 'suppressed',
    validation_errors: [`SMS suppressed: ${state.reason ?? 'unknown'}`],
    source,
  });
  return true;
}

async function upsertAudienceMemberBestEffort(
  artist_id: string,
  normalizedEmail: string,
  subscriptionId: string,
  visitorFingerprint: string | null = null
): Promise<void> {
  try {
    await db.execute(drizzleSql`
      WITH existing AS (
        UPDATE audience_members
        SET last_seen_at = now(), updated_at = now()
        WHERE creator_profile_id = ${artist_id} AND email = ${normalizedEmail}
        RETURNING id
      ), identified AS (
        UPDATE audience_members
        SET type = 'email', display_name = 'Subscriber', email = ${normalizedEmail},
            last_seen_at = now(), updated_at = now()
        WHERE creator_profile_id = ${artist_id} AND fingerprint = ${visitorFingerprint}
          AND type = 'anonymous' AND email IS NULL AND phone IS NULL
          AND NOT EXISTS (SELECT FROM existing)
        RETURNING id
      )
      INSERT INTO audience_members (creator_profile_id, fingerprint, type, display_name, email, visits)
      SELECT ${artist_id}, ${`fan:${subscriptionId}`}, 'email', 'Subscriber', ${normalizedEmail}, 0
      WHERE NOT EXISTS (SELECT FROM existing) AND NOT EXISTS (SELECT FROM identified)
      ON CONFLICT (creator_profile_id, fingerprint) DO NOTHING
    `);
  } catch (error) {
    void captureError(
      'Notifications audience member upsert failed (best-effort)',
      error,
      {
        artistId: artist_id,
        email: normalizedEmail,
      }
    );
  }
}

interface ArtistProfileResult {
  profile: {
    id: string;
    displayName: string | null;
    username: string | null;
    creatorIsPro: boolean;
    creatorClerkId: string | null;
    settings: Record<string, unknown> | null;
  };
  dynamicEnabled: boolean;
}

/** Fetches a published, claimed artist profile and dynamic engagement status. */
async function fetchArtistProfile(
  artist_id: string
): Promise<ArtistProfileResult | NotificationSubscribeDomainResponse> {
  const [artistProfile] = await db
    .select({
      id: creatorProfiles.id,
      displayName: creatorProfiles.displayName,
      username: creatorProfiles.username,
      usernameNormalized: creatorProfiles.usernameNormalized,
      isPublic: creatorProfiles.isPublic,
      isClaimed: creatorProfiles.isClaimed,
      settings: creatorProfiles.settings,
      ownerEmail: users.email,
      creatorIsPro: users.isPro,
      creatorClerkId: users.clerkId,
    })
    .from(creatorProfiles)
    .leftJoin(users, eq(users.id, creatorProfiles.userId))
    .where(
      and(
        eq(creatorProfiles.id, artist_id),
        eq(creatorProfiles.isPublic, true),
        eq(creatorProfiles.isClaimed, true)
      )
    )
    .limit(1);

  if (
    !artistProfile ||
    artistProfile.isPublic === false ||
    artistProfile.isClaimed === false ||
    shouldHideTestProfileFromDirectUrl({
      handle: artistProfile.usernameNormalized ?? artistProfile.username,
      ownerEmail: artistProfile.ownerEmail,
      settings: artistProfile.settings,
    })
  ) {
    await trackSubscribeError({
      artist_id: null,
      error_type: 'artist_not_found',
    });
    return buildSubscribeNotFoundError();
  }

  const creatorIsPro = !!artistProfile.creatorIsPro;
  const creatorClerkId =
    typeof artistProfile.creatorClerkId === 'string'
      ? artistProfile.creatorClerkId
      : null;

  const dynamicEnabled = creatorIsPro;

  return {
    profile: {
      id: artistProfile.id,
      displayName: artistProfile.displayName,
      username: artistProfile.username,
      creatorIsPro,
      creatorClerkId,
      settings: artistProfile.settings,
    },
    dynamicEnabled,
  };
}

function isArtistProfileResult(
  result: ArtistProfileResult | NotificationSubscribeDomainResponse
): result is ArtistProfileResult {
  return 'profile' in result && 'dynamicEnabled' in result;
}

/**
 * Sends subscription confirmation email (for single opt-in / post-confirmation).
 */
async function sendSubscriptionConfirmationEmail(
  artist_id: string,
  normalizedEmail: string,
  artistProfile: { displayName: string | null; username: string | null }
): Promise<Awaited<ReturnType<typeof sendNotification>>> {
  const profileUrl = `${BASE_URL.replace(/\/$/, '')}/${artistProfile.username}`;
  const artistName =
    artistProfile.displayName || artistProfile.username || 'this artist';
  const email = getFanSubscriptionConfirmedEmail({ artistName, profileUrl });
  const dedupKey = `notification_subscribe:${artist_id}:${normalizedEmail}`;

  return sendNotification(
    {
      id: dedupKey,
      dedupKey,
      category: 'transactional',
      emailRoute: {
        stream: 'transactional',
        purpose: 'fan-subscription-confirmed',
        fanArtistId: artist_id,
        consent: 'opt-in',
      },
      subject: email.subject,
      text: email.text,
      html: email.html,
      channels: ['email'],
      respectUserPreferences: false,
      dismissible: true,
    },
    {
      email: normalizedEmail,
      creatorProfileId: artist_id,
    }
  );
}

/**
 * Sends email OTP verification code for fan subscription confirmation.
 */
async function sendSubscriptionVerificationEmail(
  artist_id: string,
  normalizedEmail: string,
  artistProfile: { displayName: string | null; username: string | null },
  otpCode: string
): Promise<Awaited<ReturnType<typeof sendNotification>>> {
  const artistName =
    artistProfile.displayName || artistProfile.username || 'this artist';
  const email = getFanSubscriptionVerifyEmail({ artistName, otpCode });
  const dedupKey = `notification_verify:${artist_id}:${normalizedEmail}`;

  return sendNotification(
    {
      id: dedupKey,
      dedupKey,
      category: 'transactional',
      emailRoute: {
        stream: 'transactional',
        purpose: 'fan-subscription-verify',
        consent: 'auth-request',
      },
      subject: email.subject,
      text: email.text,
      html: email.html,
      channels: ['email'],
      respectUserPreferences: false,
      dismissible: false,
    },
    {
      email: normalizedEmail,
      creatorProfileId: artist_id,
    }
  );
}

interface EmailOtpResult {
  otpCode: string;
  otpHash: string;
  otpExpiresAt: Date;
}

function createEmailOtp(): EmailOtpResult {
  const otpCode = generateFanCaptureEmailOtpCode();
  return {
    otpCode,
    otpHash: hashEmailOtp(otpCode),
    otpExpiresAt: buildEmailOtpExpiry(),
  };
}

/**
 * Determines whether the email subscriber needs OTP verification.
 * Returns true for new subscribers (no confirmedAt), false for existing confirmed ones.
 */
async function shouldRequireEmailVerification(
  channel: NotificationChannel,
  normalizedEmail: string | null,
  artist_id: string
): Promise<boolean> {
  if (channel !== 'email' || !normalizedEmail) return false;

  const existing = await db
    .select({ confirmedAt: notificationSubscriptions.confirmedAt })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, artist_id),
        eq(notificationSubscriptions.channel, 'email'),
        eq(notificationSubscriptions.email, normalizedEmail)
      )
    )
    .limit(1);

  return !existing[0]?.confirmedAt;
}

/**
 * Builds the upsert conflict target and update set for a subscription insert.
 */
function buildUpsertConfig(
  channel: NotificationChannel,
  shouldVerifyEmail: boolean,
  emailOtp: EmailOtpResult | null,
  ipAddress: string | null,
  source: string | undefined,
  smsConsentSnapshot: ConsentSnapshot | null,
  smsConsentAt: Date
) {
  const target =
    channel === 'email'
      ? [
          notificationSubscriptions.creatorProfileId,
          notificationSubscriptions.email,
        ]
      : [
          notificationSubscriptions.creatorProfileId,
          notificationSubscriptions.phone,
        ];

  const emailVerifyFields = shouldVerifyEmail
    ? {
        confirmedAt: null,
        emailOtpHash: emailOtp?.otpHash,
        emailOtpExpiresAt: emailOtp?.otpExpiresAt,
        emailOtpLastSentAt: new Date(),
        emailOtpAttempts: 0,
      }
    : {};

  const smsConsentFields =
    channel === 'sms' && smsConsentSnapshot
      ? {
          smsConsentAt: drizzleSql`COALESCE(${notificationSubscriptions.smsConsentAt}, ${smsConsentAt})`,
          smsConsentTextHash: drizzleSql`COALESCE(${notificationSubscriptions.smsConsentTextHash}, ${smsConsentSnapshot.textHash})`,
          smsConsentVersion: drizzleSql`COALESCE(${notificationSubscriptions.smsConsentVersion}, ${smsConsentSnapshot.version})`,
        }
      : {};

  const set =
    channel === 'email'
      ? { ...emailVerifyFields, ipAddress, source }
      : { ipAddress, source, ...smsConsentFields };

  return { target, set };
}

/**
 * Dispatches the appropriate subscription email based on channel type.
 */
async function dispatchSubscriptionEmail(
  channel: NotificationChannel,
  normalizedEmail: string | null,
  artist_id: string,
  artistProfile: { displayName: string | null; username: string | null },
  otpCode: string | null
): Promise<Awaited<ReturnType<typeof sendNotification>> | null> {
  if (channel !== 'email' || !normalizedEmail) return null;

  if (otpCode) {
    return sendSubscriptionVerificationEmail(
      artist_id,
      normalizedEmail,
      artistProfile,
      otpCode
    );
  }

  return sendSubscriptionConfirmationEmail(
    artist_id,
    normalizedEmail,
    artistProfile
  );
}

function resolveGeoContext(
  headers: Headers | undefined,
  fallbackCountry: string | null | undefined,
  fallbackCity: string | null | undefined
) {
  const ipAddress = getForwardedIp(headers);
  const geoCountry =
    getHeader(headers, 'x-vercel-ip-country') ||
    getHeader(headers, 'cf-ipcountry') ||
    null;
  const geoCity = getHeader(headers, 'x-vercel-ip-city');
  return {
    ipAddress,
    countryCode: sanitizeCountryCode(geoCountry ?? fallbackCountry),
    cityValue: sanitizeCity(fallbackCity ?? geoCity),
  };
}

function buildSubscriptionValues(params: {
  artist_id: string;
  channel: NotificationChannel;
  normalizedEmail: string | null;
  normalizedPhone: string | null;
  countryCode: string | null | undefined;
  cityValue: string | null | undefined;
  ipAddress: string | null | undefined;
  source: string;
  defaultPreferences: FanNotificationPreferences;
  shouldVerifyEmail: boolean;
  emailOtp: EmailOtpResult | null;
  smsConsentSnapshot: ConsentSnapshot | null;
  smsConsentAt: Date;
}) {
  const {
    artist_id,
    channel,
    normalizedEmail,
    normalizedPhone,
    countryCode,
    cityValue,
    ipAddress,
    source,
    defaultPreferences,
    shouldVerifyEmail,
    emailOtp,
    smsConsentSnapshot,
    smsConsentAt,
  } = params;

  return {
    creatorProfileId: artist_id,
    channel,
    email: normalizedEmail,
    phone: channel === 'sms' ? normalizedPhone : null,
    countryCode,
    city: cityValue,
    ipAddress,
    source,
    preferences: defaultPreferences,
    confirmedAt: channel === 'sms' || shouldVerifyEmail ? null : new Date(),
    ...(smsConsentSnapshot
      ? {
          smsConsentAt,
          smsConsentTextHash: smsConsentSnapshot.textHash,
          smsConsentVersion: smsConsentSnapshot.version,
        }
      : {}),
    emailOtpHash: emailOtp?.otpHash,
    emailOtpExpiresAt: emailOtp?.otpExpiresAt,
    emailOtpLastSentAt: emailOtp ? new Date() : null,
    emailOtpAttempts: 0,
    artistEmailOptInAt: null,
    artistEmailOptOutAt: null,
  };
}

function refreshAudience(artistId: string) {
  try {
    revalidateTag(createAudienceDataTag(artistId), { expire: 0 });
  } catch (error) {
    void captureError('Audience refresh failed', error, { artistId });
  }
}

export const subscribeToNotificationsDomain = async (
  payload: unknown,
  context: NotificationDomainContext = {}
): Promise<NotificationSubscribeDomainResponse> => {
  const runtimeStart = Date.now();
  const bodyObject = isRecord(payload) ? payload : {};

  try {
    await trackSubscribeAttempt(bodyObject);

    const result = subscribeSchema.safeParse(payload);

    if (!result.success) {
      const props = extractPayloadProps(bodyObject);
      const validationErrors = result.error.issues.map(issue => issue.message);
      await trackSubscribeError({
        artist_id: null,
        error_type: 'validation_error',
        validation_errors: validationErrors,
        source_context: props.source_context,
      });
      return buildSubscribeValidationError(validationErrors[0]);
    }

    const {
      artist_id,
      email,
      phone,
      channel,
      source,
      source_context,
      country_code,
      city,
    } = result.data;

    const artistResult = await fetchArtistProfile(artist_id);
    if (!isArtistProfileResult(artistResult)) {
      return artistResult;
    }
    const { profile: artistProfile, dynamicEnabled } = artistResult;
    const creatorIsPro = artistProfile.creatorIsPro;

    const { ipAddress, countryCode, cityValue } = resolveGeoContext(
      context.headers,
      country_code,
      city
    );

    if (channel === 'sms' && !isFanSmsAvailable(creatorIsPro, country_code)) {
      await trackSubscribeError({
        artist_id,
        error_type: creatorIsPro ? 'sms_unavailable' : 'sms_requires_pro',
        source,
        source_context,
      });
      return buildSubscribeValidationError(
        'Text alerts are unavailable. Sign up with email instead.'
      );
    }

    const normalizedEmail =
      channel === 'email' ? (normalizeSubscriptionEmail(email) ?? null) : null;
    const normalizedPhone =
      channel === 'sms' ? (normalizeSubscriptionPhone(phone) ?? null) : null;

    const validationError = await validateContactForChannel(
      channel,
      normalizedEmail,
      normalizedPhone,
      artist_id,
      source
    );
    if (validationError) {
      return validationError;
    }

    // Check if email is suppressed (hard bounce, spam complaint, etc.)
    const suppressionError = await checkEmailSuppression(
      channel,
      normalizedEmail,
      artist_id,
      source
    );
    if (suppressionError) {
      return suppressionError;
    }

    // STOP and blocked numbers get the same answer as a pending subscribe and
    // no write, so the response does not reveal suppression state.
    if (
      await isSmsSubscribeSuppressed(
        channel,
        normalizedPhone,
        artist_id,
        source
      )
    ) {
      return buildSmsPendingSubscribeResponse(dynamicEnabled);
    }

    // Default preferences: all content categories enabled
    const defaultPreferences: FanNotificationPreferences = {
      releasePreview: true,
      releaseDay: true,
      newMusic: true,
      tourDates: true,
      merch: true,
      general: true,
    };

    // Check if email subscriber needs OTP verification (Sentry HIGH bug fix)
    const shouldVerifyEmail = await shouldRequireEmailVerification(
      channel,
      normalizedEmail,
      artist_id
    );
    const emailOtp = shouldVerifyEmail ? createEmailOtp() : null;
    const smsConsentSnapshot =
      channel === 'sms' ? getCurrentConsentSnapshot() : null;
    const smsConsentAt = new Date();

    const upsertConfig = buildUpsertConfig(
      channel,
      shouldVerifyEmail,
      emailOtp,
      ipAddress,
      source,
      smsConsentSnapshot,
      smsConsentAt
    );

    const [saved] = await db
      .insert(notificationSubscriptions)
      .values(
        buildSubscriptionValues({
          artist_id,
          channel,
          normalizedEmail,
          normalizedPhone,
          countryCode,
          cityValue,
          ipAddress,
          source,
          defaultPreferences,
          shouldVerifyEmail,
          emailOtp,
          smsConsentSnapshot,
          smsConsentAt,
        })
      )
      .onConflictDoUpdate(upsertConfig)
      .returning({ id: notificationSubscriptions.id });

    if (channel === 'email' && normalizedEmail) {
      await upsertAudienceMemberBestEffort(
        artist_id,
        normalizedEmail,
        saved.id,
        createFingerprint(ipAddress, getHeader(context.headers, 'user-agent'))
      );
    }

    // JOV-1842: propagate denormalized alert state to audience_members so the
    // audience table shows the bell within one request.
    await syncAudienceAlertState(artist_id, {
      email: normalizedEmail,
      phone: normalizedPhone,
    });

    if (channel === 'sms') {
      // Double opt-in: the form post only records a pending row. Funnel, CAPI
      // and subscribe-success events fire when the join text confirms it.
      return buildSmsPendingSubscribeResponse(dynamicEnabled);
    }

    refreshAudience(artist_id);
    await trackSubscribeSuccess({
      artist_id,
      channel,
      email_domain: normalizedEmail ? normalizedEmail.split('@')[1] : undefined,
      phone_present: Boolean(normalizedPhone),
      country_code: countryCode ?? undefined,
      source,
      source_context,
      creator_is_pro: creatorIsPro,
      dynamic_enabled: dynamicEnabled,
    });
    // Email OTP subscribers reach `subscribed` in verifyEmailOtpDomain().
    if (!shouldVerifyEmail) {
      await recordFunnelStep({
        funnel: 'fan_subscribe',
        step: 'subscribed',
        cohort: getAccountMetricCohort(normalizedEmail),
      });
    }

    // Fire CAPI Subscribe event for immediately-confirmed subscriptions (email
    // subscribers who are already verified from a previous subscription).
    // Email OTP subscribers fire this event in verifyEmailOtpDomain() instead.
    if (!shouldVerifyEmail) {
      void fireSubscribeCAPIEvent({
        creatorProfileId: artist_id,
        email: normalizedEmail ?? undefined,
        phone: normalizedPhone ?? undefined,
        ipAddress: ipAddress ?? undefined,
        userAgent: getHeader(context.headers, 'user-agent') ?? undefined,
        sourceUrl: getHeader(context.headers, 'referer') ?? undefined,
      });
    }

    const dispatchResult = await dispatchSubscriptionEmail(
      channel,
      normalizedEmail,
      artist_id,
      artistProfile,
      emailOtp?.otpCode ?? null
    );

    return buildSubscribeSuccessResponse(
      dynamicEnabled,
      dispatchResult?.delivered.includes('email') ?? false,
      Math.round(Date.now() - runtimeStart),
      shouldVerifyEmail
    );
  } catch (error) {
    await trackServerError('subscribe', error);
    captureError('Notifications Subscribe Domain Error', error);
    return buildSubscribeServerError();
  }
};

export const verifyEmailOtpDomain = async (
  payload: unknown
): Promise<
  NotificationDomainResponse<{
    success: true;
    message: string;
    managementToken: string | null;
  }>
> => {
  const parsed = verifyEmailOtpSchema.safeParse(payload);
  if (!parsed.success) {
    return buildValidationErrorResponse('Invalid verification code');
  }

  const normalizedEmail = normalizeSubscriptionEmail(parsed.data.email);
  if (!normalizedEmail || !isValidEmailOtpFormat(parsed.data.otp_code)) {
    return buildValidationErrorResponse('Invalid verification code');
  }

  const [subscription] = await db
    .select({
      id: notificationSubscriptions.id,
      emailOtpHash: notificationSubscriptions.emailOtpHash,
      emailOtpExpiresAt: notificationSubscriptions.emailOtpExpiresAt,
      emailOtpAttempts: notificationSubscriptions.emailOtpAttempts,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, parsed.data.artist_id),
        eq(notificationSubscriptions.channel, 'email'),
        eq(notificationSubscriptions.email, normalizedEmail)
      )
    )
    .limit(1);

  if (!subscription) {
    return buildValidationErrorResponse('Invalid verification code');
  }

  const now = new Date();
  if (
    !subscription.emailOtpHash ||
    !subscription.emailOtpExpiresAt ||
    now > subscription.emailOtpExpiresAt
  ) {
    return buildValidationErrorResponse('Code expired. Request a new code.');
  }

  const tooManyAttempts = () =>
    buildValidationErrorResponse('Too many attempts. Request a new code.');
  if ((subscription.emailOtpAttempts ?? 0) >= EMAIL_OTP_MAX_ATTEMPTS) {
    return tooManyAttempts();
  }

  const currentOtp = {
    id: subscription.id,
    emailOtpHash: subscription.emailOtpHash,
  };
  if (!(await spendEmailOtpAttempt(currentOtp, now))) return tooManyAttempts();

  if (hashEmailOtp(parsed.data.otp_code) !== subscription.emailOtpHash) {
    return buildValidationErrorResponse('Invalid verification code');
  }

  if (!(await consumeEmailOtp(currentOtp, now))) {
    return buildValidationErrorResponse('Invalid verification code');
  }

  await upsertAudienceMemberBestEffort(
    parsed.data.artist_id,
    normalizedEmail,
    subscription.id
  );

  // JOV-1842: propagate confirmed alert state to audience_members.
  await syncAudienceAlertState(parsed.data.artist_id, {
    email: normalizedEmail,
  });
  refreshAudience(parsed.data.artist_id);

  await recordFunnelStep({
    funnel: 'fan_subscribe',
    step: 'subscribed',
    cohort: getAccountMetricCohort(normalizedEmail),
  });

  // Fire CAPI Subscribe event now that the email subscriber is confirmed
  void fireSubscribeCAPIEvent({
    creatorProfileId: parsed.data.artist_id,
    email: normalizedEmail ?? undefined,
  });

  return {
    status: 200,
    body: {
      success: true,
      message: 'Email verified successfully',
      managementToken: generateSubscriptionManagementToken(
        parsed.data.artist_id,
        normalizedEmail
      ),
    },
  };
};

export const unsubscribeFromNotificationsDomain = async (
  payload: unknown,
  context: { managementToken?: string | null } = {}
): Promise<NotificationDomainResponse<NotificationUnsubscribeResponse>> => {
  const bodyObject = isRecord(payload) ? payload : {};

  try {
    const result = unsubscribeSchema.safeParse(payload);

    await trackUnsubscribeAttempt(bodyObject);

    if (!result.success) {
      await trackUnsubscribeError({
        artist_id: null,
        error_type: 'validation_error',
        validation_errors: result.error.format()._errors,
        channel: inferChannel(bodyObject),
      });
      return buildValidationErrorResponse('Invalid request data');
    }

    const { artist_id, email, phone, token, method, channel } = result.data;

    const validation = await authorizeUnsubscribeRequest(
      email,
      phone,
      token ?? context.managementToken ?? undefined,
      artist_id,
      method,
      channel
    );

    if ('status' in validation) {
      return validation;
    }

    const { normalizedEmail, normalizedPhone, targetChannel } = validation;

    const whereClauses = [
      eq(notificationSubscriptions.creatorProfileId, artist_id),
      eq(notificationSubscriptions.email, normalizedEmail),
      eq(notificationSubscriptions.channel, targetChannel),
    ];

    await db.delete(notificationSubscriptions).where(and(...whereClauses));

    // JOV-1842: propagate the unsubscribe to audience_members.
    await syncAudienceAlertState(artist_id, {
      email: normalizedEmail,
      phone: normalizedPhone,
    });

    await trackUnsubscribeSuccess({
      artist_id,
      method,
      channel: targetChannel,
    });

    return buildUnsubscribeSuccessResponse();
  } catch (error) {
    await trackServerError('unsubscribe', error);
    captureError('Notifications Unsubscribe Domain Error', error);
    return buildServerErrorResponse();
  }
};

/**
 * Build subscription query clauses for the given contact details.
 */
function buildSubscriptionClauses(
  normalizedEmail: string | null,
  normalizedPhone: string | null
): Array<ReturnType<typeof and>> {
  const clauses: Array<ReturnType<typeof and>> = [];

  if (normalizedEmail) {
    clauses.push(
      and(
        eq(notificationSubscriptions.channel, 'email'),
        eq(notificationSubscriptions.email, normalizedEmail)
      )
    );
  }

  if (normalizedPhone) {
    clauses.push(
      and(
        eq(notificationSubscriptions.channel, 'sms'),
        eq(notificationSubscriptions.phone, normalizedPhone)
      )
    );
  }

  return clauses;
}

/**
 * Merge subscription rows into channel states, contact details, and preferences.
 */
function mergeSubscriptionRows(
  rows: Array<{
    channel: string;
    email: string | null;
    phone: string | null;
    preferences: FanNotificationPreferences | null;
    artistPhoneOptInAt: Date | null;
    artistEmailOptInAt: Date | null;
    artistEmailOptOutAt: Date | null;
    settings: Record<string, unknown> | null;
  }>
) {
  const channels: NotificationSubscriptionState = { email: false, sms: false };
  const details: NotificationContactValues = {};
  let mergedPrefs: FanNotificationPreferences | undefined;
  let artistPhoneOptedIn = false;
  let artistEmailReady = false;
  let artistEmailOptedIn = false;

  for (const row of rows) {
    if (row.channel === 'email' && row.email) {
      channels.email = true;
      details.email = row.email;
      artistEmailOptedIn = isArtistEmailOptedIn(
        row.artistEmailOptInAt,
        row.artistEmailOptOutAt
      );
    }

    if (row.channel === 'sms' && row.phone) {
      channels.sms = true;
      details.sms = row.phone;
      artistPhoneOptedIn = Boolean(row.artistPhoneOptInAt);
    }

    if (!mergedPrefs && row.preferences) {
      mergedPrefs = row.preferences;
    }

    if (!artistEmailReady) {
      artistEmailReady = readArtistEmailReadyFromSettings(row.settings);
    }
  }

  return {
    channels,
    details,
    mergedPrefs,
    artistPhoneOptedIn,
    artistEmail: buildArtistEmailState(artistEmailOptedIn, artistEmailReady),
  };
}

export const getNotificationStatusDomain = async (
  payload: unknown
): Promise<NotificationDomainResponse<NotificationStatusResponse>> => {
  try {
    const result = statusSchema.safeParse(payload);

    if (!result.success) {
      return buildValidationErrorResponse('Invalid request data');
    }

    const { artist_id, email, phone } = result.data;
    const normalizedEmail = normalizeSubscriptionEmail(email) ?? null;
    const normalizedPhone = normalizeSubscriptionPhone(phone) ?? null;

    if (phone && !normalizedPhone) {
      return buildValidationErrorResponse(
        'Please provide a valid phone number'
      );
    }

    const valueClauses = buildSubscriptionClauses(
      normalizedEmail,
      normalizedPhone
    );

    if (valueClauses.length === 0) {
      return buildValidationErrorResponse('Contact required to check status');
    }

    const rows = await db
      .select({
        channel: notificationSubscriptions.channel,
        email: notificationSubscriptions.email,
        phone: notificationSubscriptions.phone,
        preferences: notificationSubscriptions.preferences,
        artistPhoneOptInAt: notificationSubscriptions.artistPhoneOptInAt,
        artistEmailOptInAt: notificationSubscriptions.artistEmailOptInAt,
        artistEmailOptOutAt: notificationSubscriptions.artistEmailOptOutAt,
        settings: creatorProfiles.settings,
      })
      .from(notificationSubscriptions)
      .innerJoin(
        creatorProfiles,
        eq(creatorProfiles.id, notificationSubscriptions.creatorProfileId)
      )
      .where(
        and(
          eq(notificationSubscriptions.creatorProfileId, artist_id),
          or(...valueClauses)
        )
      )
      .limit(2);

    const { channels, details, mergedPrefs, artistEmail, artistPhoneOptedIn } =
      mergeSubscriptionRows(rows);

    return buildStatusSuccessResponse(
      channels,
      details,
      rows.length > 0 ? pickJovieAlertPreferences(mergedPrefs) : undefined,
      artistEmail,
      artistPhoneOptedIn
    );
  } catch (error) {
    captureError('Notifications Status Domain Error', error);
    return buildServerErrorResponse();
  }
};

export const updateNotificationPreferencesDomain = async (
  target: NotificationTarget,
  updates: Partial<NotificationPreferences>
) => {
  await updateNotificationPreferences(target, updates);
};

/**
 * Returns true when the requested change would widen the notifications a
 * subscription row receives — enabling a disabled category or opting in to
 * artist emails. Escalations require proof of mailbox control (management
 * token from the email OTP flow); opt-outs stay open.
 */
function isNotificationScopeEscalation(
  row: {
    preferences: FanNotificationPreferences | null;
    artistEmailOptInAt: Date | null;
    artistEmailOptOutAt: Date | null;
  },
  preferences: Partial<NotificationContentPreferences> | undefined,
  artistEmailOptIn: boolean | undefined
): boolean {
  if (preferences) {
    const current = mergeJovieAlertPreferences(row.preferences, {});
    const merged = mergeJovieAlertPreferences(row.preferences, preferences);
    for (const key of Object.keys(
      merged
    ) as (keyof FanNotificationPreferences)[]) {
      if (merged[key] === true && current[key] !== true) {
        return true;
      }
    }
  }

  return (
    artistEmailOptIn === true &&
    !isArtistEmailOptedIn(row.artistEmailOptInAt, row.artistEmailOptOutAt)
  );
}

export const updateContentPreferencesDomain = async (
  payload: unknown,
  context?: {
    managementToken?: string | null;
    verifyPhone?: (
      intentId: string,
      artistId: string,
      phone: string
    ) => Promise<boolean>;
  }
): Promise<NotificationDomainResponse<{ success: true; updated: number }>> => {
  try {
    const result = updateContentPreferencesSchema.safeParse(payload);

    if (!result.success) {
      return buildValidationErrorResponse('Invalid request data');
    }

    const {
      artist_id,
      email,
      phone,
      preferences,
      artist_email_opt_in,
      artist_phone_opt_in,
      sms_intent_id,
      management_token,
    } = result.data;
    const normalizedEmail = normalizeSubscriptionEmail(email) ?? null;
    const normalizedPhone = normalizeSubscriptionPhone(phone) ?? null;

    if (!normalizedEmail && !normalizedPhone) {
      return buildMissingIdentifierResponse(
        'Contact required to update preferences'
      );
    }

    if (typeof artist_email_opt_in === 'boolean' && !normalizedEmail) {
      return buildValidationErrorResponse(
        'Email is required to manage artist alerts'
      );
    }

    const subs = notificationSubscriptions;

    if (artist_phone_opt_in !== undefined && !normalizedPhone) {
      return buildValidationErrorResponse(
        'Phone is required to manage number sharing'
      );
    }
    // A typed number, an email OTP and a past subscription are not proof
    // that this browser controls the number being shared.
    if (
      artist_phone_opt_in &&
      !(
        normalizedPhone &&
        sms_intent_id &&
        (await context?.verifyPhone?.(
          sms_intent_id,
          artist_id,
          normalizedPhone
        ))
      )
    ) {
      return buildErrorResponse(
        403,
        'Confirm your number before sharing it',
        'forbidden'
      );
    }
    const contactClauses = buildSubscriptionClauses(
      normalizedEmail,
      normalizedPhone
    );

    // First read existing preferences so we can merge
    const existing = await db
      .select({
        id: subs.id,
        email: subs.email,
        phone: subs.phone,
        confirmedAt: subs.confirmedAt,
        unsubscribedAt: subs.unsubscribedAt,
        preferences: subs.preferences,
        channel: subs.channel,
        artistEmailOptInAt: subs.artistEmailOptInAt,
        artistEmailOptOutAt: subs.artistEmailOptOutAt,
      })
      .from(subs)
      .where(and(eq(subs.creatorProfileId, artist_id), or(...contactClauses)))
      .limit(2);

    if (existing.length === 0) {
      return buildValidationErrorResponse('No subscription found');
    }

    if (
      artist_phone_opt_in !== undefined &&
      !existing.some(
        row =>
          row.channel === 'sms' &&
          row.phone === normalizedPhone &&
          (!artist_phone_opt_in || (row.confirmedAt && !row.unsubscribedAt))
      )
    ) {
      return buildValidationErrorResponse('No matching text subscription');
    }

    if (
      artist_email_opt_in &&
      !existing.some(
        row => row.channel === 'email' && row.email === normalizedEmail
      )
    ) {
      return buildErrorResponse(
        403,
        'Verify your email to enable notifications',
        'forbidden'
      );
    }
    // Fail closed on scope escalation: enabling notifications (a disabled
    // category or artist email opt-in) requires a management token issued
    // by the email OTP flow and bound to this artist + email. Opting out
    // never requires proof of control.
    const token = management_token ?? context?.managementToken ?? null;
    for (const row of existing) {
      if (
        !isNotificationScopeEscalation(
          row,
          preferences,
          row.channel === 'email' ? artist_email_opt_in : undefined
        )
      ) {
        continue;
      }
      const authorized =
        normalizedEmail !== null &&
        row.channel === 'email' &&
        row.email === normalizedEmail &&
        verifySubscriptionManagementToken(token, artist_id, normalizedEmail);
      if (!authorized) {
        return buildErrorResponse(
          403,
          'Verify your email to enable notifications',
          'forbidden'
        );
      }
    }

    // Merge new preferences into each subscription row
    let totalUpdated = 0;
    for (const row of existing) {
      const nextValues: {
        preferences?: FanNotificationPreferences;
        artistPhoneOptInAt?: Date | null;
        artistEmailOptInAt?: Date | null;
        artistEmailOptOutAt?: Date | null;
      } = {};

      if (preferences) {
        nextValues.preferences = mergeJovieAlertPreferences(
          row.preferences,
          preferences
        );
      }

      if (
        row.channel === 'email' &&
        typeof artist_email_opt_in === 'boolean' &&
        normalizedEmail
      ) {
        nextValues.artistEmailOptInAt = artist_email_opt_in ? new Date() : null;
        nextValues.artistEmailOptOutAt = artist_email_opt_in
          ? null
          : new Date();
      }

      if (
        row.channel === 'sms' &&
        row.phone === normalizedPhone &&
        artist_phone_opt_in !== undefined
      ) {
        nextValues.artistPhoneOptInAt = artist_phone_opt_in ? new Date() : null;
      }
      if (!Object.keys(nextValues).length) continue;
      const [updated] = await db
        .update(subs)
        .set(nextValues)
        .where(eq(subs.id, row.id))
        .returning({ id: subs.id });

      if (updated) totalUpdated++;
    }

    return {
      status: 200,
      body: { success: true, updated: totalUpdated },
    };
  } catch (error) {
    captureError('Content preferences update error', error);
    return buildServerErrorResponse();
  }
};

export const AUDIENCE_COOKIE_NAME = AUDIENCE_IDENTIFIED_COOKIE;

/**
 * Every subscription row (including revoked and unsubscribed) for the given
 * normalized identifiers, so share consent can be resolved per person.
 * Used by lib/audience/share-gate.server.ts.
 */
export async function selectShareConsentRows(
  tx: Pick<typeof db, 'select'>,
  creatorProfileId: string,
  emails: readonly string[],
  phones: readonly string[]
) {
  const match = [
    emails.length
      ? inArray(
          drizzleSql<string>`lower(trim(${notificationSubscriptions.email}))`,
          [...emails]
        )
      : undefined,
    phones.length
      ? inArray(drizzleSql<string>`trim(${notificationSubscriptions.phone})`, [
          ...phones,
        ])
      : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);

  return tx
    .select({
      email: notificationSubscriptions.email,
      phone: notificationSubscriptions.phone,
      phoneOptInAt: notificationSubscriptions.artistPhoneOptInAt,
      optInAt: notificationSubscriptions.artistEmailOptInAt,
      optOutAt: notificationSubscriptions.artistEmailOptOutAt,
      confirmedAt: notificationSubscriptions.confirmedAt,
      unsubscribedAt: notificationSubscriptions.unsubscribedAt,
    })
    .from(notificationSubscriptions)
    .where(
      and(
        eq(notificationSubscriptions.creatorProfileId, creatorProfileId),
        or(...match)
      )
    );
}
