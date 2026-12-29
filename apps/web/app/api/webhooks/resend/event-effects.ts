import 'server-only';

import { stopEnrollmentsForEmail } from '@/lib/email/campaigns/enrollment';
import {
  getCreatorByMessageId,
  recordBounce,
  recordComplaint,
  recordDelivery as recordReputationDelivery,
} from '@/lib/notifications/reputation';
import {
  addSuppression,
  logDelivery,
  type SuppressionReason,
} from '@/lib/notifications/suppression';
import { logger } from '@/lib/utils/logger';

/**
 * Resend webhook event types we handle
 */
type ResendEventType =
  | 'email.sent'
  | 'email.delivered'
  | 'email.delivery_delayed'
  | 'email.bounced'
  | 'email.complained'
  | 'email.opened'
  | 'email.clicked';

/**
 * Resend webhook payload structure
 */
export interface ResendWebhookPayload {
  type: ResendEventType;
  created_at: string;
  data: {
    tags?: Record<string, string>;
    email_id: string;
    from: string;
    to: string[];
    subject: string;
    created_at: string;
    // Bounce-specific fields
    bounce?: {
      message: string;
      // Documented values: Permanent, Transient, Undetermined
      type?: string;
      subType?: string;
      // Diagnostic code from receiving server
      diagnostic_code?: string;
    };
    // Complaint-specific fields
    complaint?: {
      // Feedback type from ISP
      feedback_type?: string;
    };
    // Click-specific fields
    click?: {
      // IP address of the clicker
      ip_address?: string;
      // Link that was clicked
      link?: string;
      // Timestamp of the click
      timestamp?: string;
      // User agent
      user_agent?: string;
    };
  };
}

/**
 * Map Resend bounce/complaint to suppression reason
 */
function getSuppressionReason(
  eventType: ResendEventType,
  bounce?: ResendWebhookPayload['data']['bounce']
): SuppressionReason | null {
  if (eventType === 'email.complained') {
    return 'spam_complaint';
  }

  if (eventType === 'email.bounced') {
    // Only an explicit Permanent may block an address forever. Transient,
    // Undetermined and any value Resend adds later expire with soft_bounce.
    if (bounce?.type) {
      return bounce.type.toLowerCase() === 'permanent'
        ? 'hard_bounce'
        : 'soft_bounce';
    }

    // No type: check for soft bounce indicators in the message
    const softBouncePatterns = [
      /mailbox full/i,
      /over quota/i,
      /temporarily/i,
      /try again/i,
      /rate limit/i,
      /421/,
      /450/,
      /451/,
      /452/,
    ];

    const message = bounce?.message;
    if (message && softBouncePatterns.some(pattern => pattern.test(message))) {
      return 'soft_bounce';
    }

    return 'hard_bounce';
  }

  return null;
}

/** In-process attempts per recipient before the delivery is failed back to Svix. */
const SUPPRESSION_ATTEMPTS = 3;
const SUPPRESSION_RETRY_BASE_MS = 50;

/**
 * A bounce or complaint that could not be made durable. The event must not be
 * acknowledged: Svix retries non-2xx deliveries, and the stored webhook_events
 * row keeps the failure (dead letter) for replay and audit.
 */
class SuppressionPersistenceError extends Error {
  constructor(
    readonly failedSuppressions: number,
    readonly failedEnrollmentStops: number
  ) {
    super(
      `Resend suppression not persisted: ${failedSuppressions} suppression write(s), ${failedEnrollmentStops} enrollment stop(s) failed`
    );
    this.name = 'SuppressionPersistenceError';
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Add one suppression, retrying failed or thrown writes. True once durable. */
async function addSuppressionWithRetry(
  email: string,
  reason: SuppressionReason,
  options: Parameters<typeof addSuppression>[3],
  eventId: string
): Promise<boolean> {
  for (let attempt = 1; attempt <= SUPPRESSION_ATTEMPTS; attempt++) {
    let failure: string | undefined;
    try {
      const result = await addSuppression(email, reason, 'webhook', options);
      if (result.success) {
        if (!result.alreadyExists) {
          logger.info('[Resend Webhook] Added suppression', {
            reason,
            eventId,
          });
        }
        return true;
      }
      failure = result.error;
    } catch (error) {
      failure = errorMessage(error);
    }
    logger.error('[Resend Webhook] Failed to add suppression', {
      error: failure ? 'Suppression write failed' : undefined,
      attempt,
      eventId,
      reason,
    });
    if (attempt < SUPPRESSION_ATTEMPTS) {
      await new Promise(resolve =>
        setTimeout(resolve, SUPPRESSION_RETRY_BASE_MS * attempt)
      );
    }
  }
  return false;
}

/**
 * Update creator reputation based on bounce or complaint
 */
async function updateCreatorReputation(
  type: ResendEventType,
  creatorProfileId: string,
  eventId: string
): Promise<void> {
  if (type === 'email.bounced') {
    const reputationResult = await recordBounce(creatorProfileId);
    if (reputationResult.statusChanged) {
      logger.warn(
        `[Resend Webhook] Creator reputation changed to ${reputationResult.newStatus}`,
        {
          creatorProfileId,
          bounceRate: reputationResult.metrics.bounceRate,
          eventId,
        }
      );
    }
    return;
  }

  if (type === 'email.complained') {
    const reputationResult = await recordComplaint(creatorProfileId);
    if (reputationResult.statusChanged) {
      logger.warn(
        `[Resend Webhook] Creator reputation changed to ${reputationResult.newStatus}`,
        {
          creatorProfileId,
          complaintRate: reputationResult.metrics.complaintRate,
          eventId,
        }
      );
    }
  }
}

/**
 * Process a bounce or complaint event
 */
export async function processBounceOrComplaint(
  event: ResendWebhookPayload,
  eventId: string
): Promise<void> {
  const { type, data } = event;
  const emails = data.to;
  const otp =
    data.tags?.purpose === 'auth-otp' ||
    data.subject === 'Your Jovie sign-in code';
  const bounceMessage = otp ? undefined : data.bounce?.message;
  const complaintType = data.complaint?.feedback_type;

  const reason = getSuppressionReason(type, data.bounce);
  if (!reason) return;

  // Calculate expiry for soft bounces (30 days)
  const expiresAt =
    reason === 'soft_bounce'
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      : undefined;

  // Durable, idempotent effects first: suppression and enrollment stops. A
  // failure here fails the delivery so Svix retries it; nothing below runs
  // twice because reputation and delivery logs come after.
  const suppressionOptions = {
    sourceEventId: eventId,
    metadata: {
      bounceCode: otp ? undefined : data.bounce?.diagnostic_code,
      bounceMessage,
      complaintType,
    },
    expiresAt,
  };
  const enrollmentReason = type === 'email.bounced' ? 'bounced' : 'complained';
  const [suppressed, enrollmentStops] = await Promise.all([
    Promise.all(
      emails.map(email =>
        addSuppressionWithRetry(email, reason, suppressionOptions, eventId)
      )
    ),
    Promise.allSettled(
      emails.map(email =>
        stopEnrollmentsForEmail(email, enrollmentReason, {
          throwOnError: true,
        })
      )
    ),
  ]);
  const failedSuppressions = suppressed.filter(ok => !ok).length;
  const failedEnrollmentStops = enrollmentStops.filter(
    settled => settled.status === 'rejected'
  ).length;
  if (failedSuppressions > 0 || failedEnrollmentStops > 0) {
    throw new SuppressionPersistenceError(
      failedSuppressions,
      failedEnrollmentStops
    );
  }

  if (otp) return;
  // Look up which creator sent this email (for reputation tracking)
  const creatorProfileId = await getCreatorByMessageId(data.email_id);

  // Attribute bounce/complaint to the sending creator's reputation
  if (creatorProfileId) {
    await updateCreatorReputation(type, creatorProfileId, eventId);
  }

  // Delivery logs are best-effort audit records.
  const deliveryLogs = await Promise.allSettled(
    emails.map(email =>
      logDelivery({
        channel: 'email',
        recipientEmail: email,
        status: type === 'email.bounced' ? 'bounced' : 'complained',
        providerMessageId: data.email_id,
        errorMessage: bounceMessage || complaintType,
        metadata: {
          eventType: type,
          bounceCode: otp ? undefined : data.bounce?.diagnostic_code,
          complaintType,
          ...(creatorProfileId && { creatorProfileId }),
        },
      })
    )
  );
  for (const settled of deliveryLogs) {
    if (settled.status === 'rejected') {
      logger.error('[Resend Webhook] Secondary operation failed', {
        error: errorMessage(settled.reason),
        eventId,
      });
    }
  }
}

/**
 * Process an open or click event from Resend
 * Note: We also have our own tracking via email pixels and wrapped links,
 * but this provides a backup signal from Resend's tracking.
 */
export async function processOpenOrClick(
  event: ResendWebhookPayload,
  eventId: string
): Promise<void> {
  const { type, data } = event;
  const eventName = type === 'email.opened' ? 'open' : 'click';

  logger.info(`[Resend Webhook] ${type}`, {
    eventId,
    emailId: data.email_id,
    clickLink: data.click?.link,
  });

  // Log the engagement event
  await Promise.all(
    data.to.map(email =>
      logDelivery({
        channel: 'email',
        recipientEmail: email,
        status: 'delivered', // Opens/clicks imply delivery
        providerMessageId: data.email_id,
        metadata: {
          eventType: type,
          engagementType: eventName,
          clickLink: data.click?.link,
          clickUserAgent: data.click?.user_agent,
        },
      })
    )
  );
}

/**
 * Process a delivery confirmation event
 */
export async function processDelivered(
  event: ResendWebhookPayload
): Promise<void> {
  const { data } = event;

  // Look up which creator sent this email (for reputation tracking)
  const creatorProfileId = await getCreatorByMessageId(data.email_id);

  // Track delivery in creator's reputation if attributed
  if (creatorProfileId) {
    await recordReputationDelivery(creatorProfileId);
  }

  // Log all deliveries in parallel
  await Promise.all(
    data.to.map(email =>
      logDelivery({
        channel: 'email',
        recipientEmail: email,
        status: 'delivered',
        providerMessageId: data.email_id,
        ...(creatorProfileId && {
          metadata: { creatorProfileId },
        }),
      })
    )
  );
}
