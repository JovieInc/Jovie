import { and, sql as drizzleSql, eq, isNull, lte, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  notificationSubscriptions as alerts,
  audienceMembers,
} from '@/lib/db/schema/analytics';
import { captureError } from '@/lib/error-tracking';

type AlertChannel = 'sms' | 'email' | 'push';

interface AlertContact {
  readonly email?: string | null;
  readonly phone?: string | null;
}

// Browser links are bound to both the signed subscription and its original
// mailbox. Reading a profile never confirms, revives or stops a subscription.
function emailSubscription(id: string, email: string) {
  return and(
    eq(alerts.id, id),
    eq(alerts.email, email),
    eq(alerts.channel, 'email')
  );
}

export async function emailSubscriptionProfile(id: string, email: string) {
  const [row] = await db
    .select({ profileId: alerts.creatorProfileId })
    .from(alerts)
    .where(emailSubscription(id, email))
    .limit(1);
  return row?.profileId;
}

export async function stopEmailAlerts(id: string, email: string) {
  const [changed] = await db
    .update(alerts)
    .set({ unsubscribedAt: new Date() })
    .where(and(emailSubscription(id, email), isNull(alerts.unsubscribedAt)))
    .returning({ profileId: alerts.creatorProfileId });
  if (changed) await syncAudienceAlertState(changed.profileId, { email });
}

async function selectActiveAlerts(
  creatorProfileId: string,
  { phone, email }: AlertContact
) {
  if (!email && !phone) return [];
  return db
    .select({
      channel: alerts.channel,
      confirmedAt: alerts.confirmedAt,
    })
    .from(alerts)
    .where(
      and(
        eq(alerts.creatorProfileId, creatorProfileId),
        lte(alerts.confirmedAt, drizzleSql`now()`),
        isNull(alerts.unsubscribedAt),
        or(
          phone ? eq(alerts.phone, phone) : undefined,
          email ? drizzleSql`lower(${alerts.email}) = ${email}` : undefined
        )
      )
    );
}

export async function hasConfirmedFanEmail(artistId: string, email: string) {
  const rows = await selectActiveAlerts(artistId, { email });
  return rows.some(row => row.channel === 'email' && row.confirmedAt != null);
}

/**
 * Recompute the denormalized alert summary on `audience_members` for a single
 * (creator_profile_id, contact) pair after a notification_subscriptions write.
 *
 * "Active" means: confirmed_at IS NOT NULL AND unsubscribed_at IS NULL.
 *
 * Always reads the canonical state from `notification_subscriptions` instead
 * of patching deltas — this keeps the denormalized columns truthful under
 * concurrent writes and webhook retries.
 *
 * Best-effort: surfaces the error to Sentry but does not throw, since the
 * subscription write itself has already succeeded and the audience row is a
 * UI-only mirror that the next backfill / write will reconcile.
 */
export async function syncAudienceAlertState(
  creatorProfileId: string,
  contact: AlertContact
): Promise<void> {
  const email = contact.email?.trim().toLowerCase() || null;
  const phone = contact.phone?.trim() || null;

  if (!email && !phone) return;

  try {
    const activeRows = await selectActiveAlerts(creatorProfileId, {
      email,
      phone,
    });

    const channelSet = new Set<AlertChannel>();
    let lastConfirmedAt: Date | null = null;
    for (const row of activeRows) {
      channelSet.add(row.channel as AlertChannel);
      if (
        row.confirmedAt &&
        (!lastConfirmedAt || row.confirmedAt > lastConfirmedAt)
      ) {
        lastConfirmedAt = row.confirmedAt;
      }
    }
    const channels = [...channelSet].sort((left, right) =>
      left.localeCompare(right)
    );
    const hasActive = channels.length > 0;

    const audienceMatchClauses = [];
    if (phone) {
      audienceMatchClauses.push(eq(audienceMembers.phone, phone));
    }
    if (email) {
      audienceMatchClauses.push(
        drizzleSql`lower(${audienceMembers.email}) = ${email}`
      );
    }

    await db
      .update(audienceMembers)
      .set({
        hasActiveAlerts: hasActive,
        activeAlertChannels: channels,
        lastAlertConfirmedAt: lastConfirmedAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(audienceMembers.creatorProfileId, creatorProfileId),
          or(...audienceMatchClauses)!
        )
      );
  } catch (error) {
    void captureError(
      'Failed to sync audience alert state',
      error instanceof Error ? error : new Error(String(error)),
      {
        creatorProfileId,
        emailPresent: Boolean(email),
        phonePresent: Boolean(phone),
      }
    );
  }
}
