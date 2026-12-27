import 'server-only';
import { and, sql as drizzleSql, eq, isNotNull, lt, ne, or } from 'drizzle-orm';
import {
  isRecordBlockingPublication,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { ingestionJobs as jobs } from '@/lib/db/schema/ingestion';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { notificationDeliveryLog as deliveries } from '@/lib/db/schema/suppression';
import { logDelivery } from '@/lib/notifications/suppression';

export async function receiptRecipient(customer: string, userId?: string) {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      accountClass: users.accountClass,
      settings: creatorProfiles.settings,
      isPublic: creatorProfiles.isPublic,
    })
    .from(users)
    .leftJoin(
      creatorProfiles,
      and(
        eq(creatorProfiles.id, users.activeProfileId),
        eq(creatorProfiles.userId, users.id)
      )
    )
    .where(userId ? eq(users.id, userId) : eq(users.stripeCustomerId, customer))
    .limit(1);
  if (!user) return undefined;
  const proof = readClaimVerification(user.settings);
  return {
    ...user,
    pending:
      user.isPublic === false &&
      proof?.status === 'pending_verification' &&
      isRecordBlockingPublication(proof),
  };
}

export async function acceptedAt(invoiceId: string) {
  const [row] = await db
    .select({ at: deliveries.createdAt })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.channel, 'email'),
        isNotNull(deliveries.providerMessageId),
        ne(deliveries.providerMessageId, ''),
        drizzleSql`${deliveries.metadata}->>'invoiceId' = ${invoiceId}`,
        drizzleSql`${deliveries.metadata}->>'notificationType' = 'subscription-receipt'`
      )
    )
    .orderBy(deliveries.createdAt)
    .limit(1);
  return row?.at;
}

// The scheduler must never run these rows. Only the audit may reclaim a
// failed or abandoned webhook claim, once. A successful claim is terminal.
export async function claimReceipt(key: string, retry = false) {
  const now = new Date();
  const [row] = await db
    .insert(jobs)
    .values({
      jobType: 'subscription-receipt',
      dedupKey: key,
      status: 'processing',
      attempts: retry ? 2 : 1,
      maxAttempts: 2,
      runAt: new Date('2099-01-01'),
      payload: {},
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: jobs.dedupKey,
      targetWhere: drizzleSql`dedup_key is not null`,
      set: { status: 'processing', attempts: 2, updatedAt: now },
      setWhere: retry
        ? and(
            lt(jobs.attempts, 2),
            or(
              eq(jobs.status, 'failed'),
              and(
                eq(jobs.status, 'processing'),
                lt(jobs.updatedAt, new Date(now.getTime() - 5 * 60_000))
              )
            )
          )
        : drizzleSql`false`,
    })
    .returning({ id: jobs.id });
  return row?.id;
}

export async function finishReceipt(
  id: string,
  reason: string | null,
  delivery?: { invoiceId: string; email: string; messageId?: string }
) {
  await db
    .update(jobs)
    .set({
      status: reason ? 'failed' : 'succeeded',
      error: reason,
      updatedAt: new Date(),
      payload: { messageId: delivery?.messageId ?? null },
    })
    .where(eq(jobs.id, id));
  if (delivery)
    await logDelivery({
      channel: 'email',
      recipientEmail: delivery.email,
      status:
        reason === 'suppressed' ? 'suppressed' : reason ? 'failed' : 'sent',
      providerMessageId: delivery.messageId,
      errorMessage: reason ?? undefined,
      metadata: {
        notificationType: 'subscription-receipt',
        invoiceId: delivery.invoiceId,
      },
    });
}
