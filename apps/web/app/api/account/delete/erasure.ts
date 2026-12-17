import { eq, inArray } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { baUsers, baVerifications } from '@/lib/db/schema/better-auth';
import { chatAuditLog, chatConversations } from '@/lib/db/schema/chat';

/**
 * Erasure steps for POST /api/account/delete that run inside the same
 * `withDbSessionTx` chain as the profile deletes. Every statement filters by
 * the resolved ids — never by RLS alone — so a partial-failure retry re-runs
 * the same idempotent filters instead of trusting cascade side effects.
 */

/**
 * Delete the user's chat history. `chat_conversations` cascades to turns,
 * messages, and conversation insights; `chat_audit_log` holds profile-edit
 * previous/new values and only set-nulls its conversation reference, so its
 * rows are deleted explicitly by user id.
 */
export async function eraseChatHistory(
  tx: DbOrTransaction,
  userId: string
): Promise<void> {
  await tx.delete(chatAuditLog).where(eq(chatAuditLog.userId, userId));
  await tx
    .delete(chatConversations)
    .where(eq(chatConversations.userId, userId));
}

/**
 * Delete the connected Better Auth identity and everything hanging off it.
 * Direct children (sessions, accounts, passkeys, OAuth clients/tokens/consents)
 * cascade on `ba_users.id`. Pending `ba_verifications` rows are keyed by
 * identifier (email/phone) rather than user id, so they are resolved from the
 * pre-delete `ba_users` row inside the same transaction: a retry after a
 * rolled-back transaction re-reads them, and after a committed one they are
 * already gone. `users.better_auth_user_id` is selected at route lookup —
 * the erasure fence nulls `users.email` but keeps that link — so the chain
 * stays retry-safe.
 */
export async function eraseBetterAuthIdentity(
  tx: DbOrTransaction,
  betterAuthUserId: string
): Promise<void> {
  const [baUser] = await tx
    .select({ email: baUsers.email, phoneNumber: baUsers.phoneNumber })
    .from(baUsers)
    .where(eq(baUsers.id, betterAuthUserId))
    .limit(1);

  const identifiers = [baUser?.email, baUser?.phoneNumber].filter(
    (identifier): identifier is string => typeof identifier === 'string'
  );
  if (identifiers.length > 0) {
    await tx
      .delete(baVerifications)
      .where(inArray(baVerifications.identifier, identifiers));
  }

  await tx.delete(baUsers).where(eq(baUsers.id, betterAuthUserId));
}
