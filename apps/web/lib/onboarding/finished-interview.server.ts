import 'server-only';

import { and, desc, sql as drizzleSql, eq, isNotNull, not } from 'drizzle-orm';
import { activatedUserSql } from '@/lib/activation/admitted-activation';
import { db } from '@/lib/db';
import { chatConversations } from '@/lib/db/schema/chat';

/**
 * The onboarding conversation of an account that was let in after its browser
 * session was already used up: the waitlist receipt clears the cookie, and
 * approval or payment arrives later. Returns null once onboarding is finished,
 * so a completed account never claims again.
 */
export async function findUnfinishedOnboardingConversation(
  userId: string
): Promise<{ readonly id: string } | null> {
  // Only onboarding transcripts keep the anonymous session they started in.
  const [conversation] = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.userId, userId),
        isNotNull(chatConversations.sessionId),
        not(activatedUserSql(drizzleSql`${userId}::uuid`))
      )
    )
    .orderBy(desc(chatConversations.createdAt))
    .limit(1);
  return conversation ?? null;
}
