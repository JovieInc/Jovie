import type { ConsentBasis, EmailStream } from '@/lib/email/streams';

/**
 * Fan-facing subscription channel — the values a fan can choose from when
 * subscribing on a public profile and the values persisted in the DB
 * (`notification_subscriptions.channel`, `notification_contacts.*Status`).
 *
 * Use this type for: subscribe/unsubscribe flows, fan preferences UI, DB-row
 * shapes. Do NOT use it as the dispatch enum on `sendNotification()` — see
 * `NotificationDeliveryChannel` below.
 */
export type NotificationChannel = 'sms' | 'email';

/**
 * App-wide outbound delivery channel — the transports `sendNotification()`
 * can target. Superset of `NotificationChannel`:
 *   - `email`, `sms` overlap with `NotificationChannel` (fan-facing)
 *   - `push` is creator-facing only
 *
 * Both fan and creator code paths converge on this enum for outbound
 * dispatch; there is no shadow type. See `docs/NOTIFICATION_GUIDELINES.md`.
 */
export type NotificationDeliveryChannel = 'email' | 'sms' | 'push';

export type NotificationCategory = 'transactional' | 'product' | 'marketing';

export interface NotificationPreferences {
  channels: Record<NotificationDeliveryChannel, boolean>;
  marketingEmails: boolean;
  dismissedNotificationIds: string[];
  preferredChannel?: NotificationDeliveryChannel;
  email?: string | null;
}

export interface NotificationTarget {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  userId?: string;
  clerkUserId?: string;
  creatorProfileId?: string;
  preferences?: Partial<NotificationPreferences>;
  preferredChannel?: NotificationDeliveryChannel;
}

/**
 * Context about the sender (creator) for emails sent on their behalf.
 * Implements the "Laylo pattern" where emails appear from "Artist Name via Jovie".
 */
export interface SenderContext {
  /** Creator profile ID for quota/reputation tracking */
  creatorProfileId: string;
  /** Display name to show in "From" field (e.g., "Artist Name via Jovie") */
  displayName: string;
  /** Optional reply-to email for the creator */
  replyToEmail?: string;
  /** Type of email for attribution tracking */
  emailType:
    | 'release_notification'
    | 'claim_invite'
    | 'marketing'
    | 'transactional'
    | 'product_update';
  /** Optional reference ID for the specific entity (release ID, etc.) */
  referenceId?: string;
}

export interface NotificationMessage {
  id?: string;
  dedupKey?: string;
  idempotencyKey?: string;
  category: NotificationCategory;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  /** Extra facts stored on the delivery log row of an accepted email. */
  deliveryMetadata?: Record<string, string>;
  /** Required whenever the email channel is used; the gateway rejects otherwise. */
  emailRoute?: EmailRoute;
  ctaUrl?: string;
  pushTitle?: string;
  pushBody?: string;
  channels?: NotificationDeliveryChannel[];
  metadata?: Record<string, unknown>;
  respectUserPreferences?: boolean;
  dismissible?: boolean;
  /** Sender context for emails sent on behalf of a creator */
  senderContext?: SenderContext;
}

export interface NotificationChannelResult {
  channel: NotificationDeliveryChannel;
  status: 'sent' | 'skipped' | 'error';
  detail?: string;
  provider?: string;
  error?: string;
}

export interface NotificationDispatchResult {
  results: NotificationChannelResult[];
  delivered: NotificationDeliveryChannel[];
  skipped: NotificationChannelResult[];
  errors: NotificationChannelResult[];
  dedupKey?: string;
}

/**
 * Where an email goes in the send gateway (apps/web/lib/email/gateway): the
 * stream, why it is sent, and the recipient's consent basis. Every email
 * declares one; the registry decides provider, sender and policy from it.
 */
export interface EmailRoute {
  stream: EmailStream;
  fanArtistId?: string;
  /** Short id of the message kind, e.g. `dunning-payment-failed`. */
  purpose: string;
  consent: ConsentBasis;
  /** Approved Ovie outbound card, for streams that require one. */
  approvalCardId?: string;
}

export interface EmailMessage extends EmailRoute {
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  /** Display name only; the sending address comes from the stream registry. */
  fromName?: string;
  /** Only for streams that allow it (inbox). */
  fromLocalPart?: string;
  cc?: string[];
  attachments?: EmailAttachment[];
}

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType?: string;
}

export interface EmailProvider {
  provider: 'gateway' | 'debug';
  sendEmail(message: EmailMessage): Promise<NotificationChannelResult>;
}

export type NotificationSubscriptionState = Partial<
  Record<NotificationChannel, boolean>
>;

export type NotificationContactValues = Partial<
  Record<NotificationChannel, string>
>;

export type NotificationErrorCode =
  | 'invalid_request'
  | 'validation_error'
  | 'not_found'
  | 'missing_identifier'
  | 'forbidden'
  | 'rate_limited'
  | 'server_error';

export interface NotificationErrorEnvelope {
  success: false;
  error: string;
  code: NotificationErrorCode;
  details?: Record<string, unknown>;
}

export interface NotificationSubscribeResponse {
  success: true;
  message: string;
  emailDispatched: boolean;
  durationMs: number;
  pendingConfirmation?: boolean;
  confirmationReceipt?: string;
  requiresOtp?: boolean;
}

export interface NotificationVerifyEmailOtpResponse {
  success: true;
  message: string;
}

export interface NotificationUnsubscribeResponse {
  success: true;
  /** Constant acknowledgement retained for compatibility, not a row count. */
  removed: 1;
  message: string;
}

export interface NotificationContentPreferences {
  newMusic?: boolean;
  tourDates?: boolean;
  merch?: boolean;
  general?: boolean;
}

export interface NotificationArtistEmailState {
  optedIn: boolean;
  pendingProvider: boolean;
  visibleToArtist: boolean;
}

/**
 * Content categories fans can subscribe to for notifications.
 * These control *what* the fan hears about (orthogonal to *how* — email/sms).
 */
export type NotificationContentType = keyof NotificationContentPreferences;

/** All available content types, ordered for UI display. */
export const NOTIFICATION_CONTENT_TYPES: readonly {
  key: NotificationContentType;
  label: string;
  description: string;
}[] = [
  {
    key: 'newMusic',
    label: 'New Music',
    description: 'New releases, singles & albums',
  },
  {
    key: 'tourDates',
    label: 'Tour Dates',
    description: 'Shows, tours & live events',
  },
  {
    key: 'merch',
    label: 'Merch',
    description: 'Launches, restocks & exclusives',
  },
  {
    key: 'general',
    label: 'General Updates',
    description: 'Announcements & other news',
  },
] as const;

export interface NotificationStatusResponse {
  success: true;
  channels: NotificationSubscriptionState;
  details: NotificationContactValues;
  contentPreferences?: NotificationContentPreferences;
  artistEmail?: NotificationArtistEmailState;
}

export type NotificationApiResponse<T> = T | NotificationErrorEnvelope;
