import 'server-only';

import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';

/**
 * The onboarding conversation of an account that was let in after its browser
 * session was already used up: the waitlist receipt clears the cookie, and
 * approval or payment arrives later. Returns null once onboarding is finished,
 * so a completed account never claims again.
 */
export async function findUnfinishedOnboardingConversation(
  userId: string
): Promise<{ readonly id: string } | null> {
  const [finished] = await db
    .select({ id: creatorProfiles.id })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.userId, userId),
        isNotNull(creatorProfiles.onboardingCompletedAt)
      )
    )
    .limit(1);
  if (finished) return null;

  // Only onboarding transcripts keep the anonymous session they started in.
  const [conversation] = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.userId, userId),
        isNotNull(chatConversations.sessionId)
      )
    )
    .orderBy(desc(chatConversations.createdAt))
    .limit(1);
  return conversation ?? null;
}
