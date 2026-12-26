import 'server-only';

import { randomUUID } from 'node:crypto';
import type { UIMessage } from 'ai';
import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import {
  decodeToolEvents,
  toolEventToMessagePart,
} from '@/lib/chat/tool-events';
import { db } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { savedOnboardingStep } from '@/lib/rate-limit/onboarding-step';
import { deriveClaimedOnboardingStateFromToolEvents } from './claimed-state';

export interface OnboardingConversationPrincipal {
  readonly userId: string | null;
  readonly sessionId: string | null;
}

/** Resume the signed browser session before falling back to account history. */
export async function findOnboardingConversation({
  userId,
  sessionId,
}: OnboardingConversationPrincipal) {
  if (sessionId) {
    const [anonymous] = await db
      .select({
        id: chatConversations.id,
        sessionId: chatConversations.sessionId,
      })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.sessionId, sessionId),
          isNull(chatConversations.userId),
          isNull(chatConversations.creatorProfileId)
        )
      )
      .orderBy(desc(chatConversations.createdAt), desc(chatConversations.id))
      .limit(1);
    if (anonymous) return { ...anonymous, owned: false };
  }
  if (userId) {
    const [owned] = await db
      .select({
        id: chatConversations.id,
        sessionId: chatConversations.sessionId,
      })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.userId, userId),
          isNotNull(chatConversations.sessionId)
        )
      )
      .orderBy(desc(chatConversations.createdAt), desc(chatConversations.id))
      .limit(1);
    if (owned) return { ...owned, owned: true };
  }
  return null;
}

/** Read-only restoration: persisted tool artifacts are rendered, never executed. */
export async function readOnboardingMessages(
  conversationId: string
): Promise<UIMessage[]> {
  const rows = await db
    .select({
      id: chatMessages.id,
      clientMessageId: chatMessages.clientMessageId,
      role: chatMessages.role,
      content: chatMessages.content,
      toolCalls: chatMessages.toolCalls,
    })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
    .limit(200);
  const transcript = rows.map(row => ({
    ...row,
    events:
      row.role === 'assistant' ? decodeToolEvents(row.toolCalls).events : [],
  }));
  const { handle } = deriveClaimedOnboardingStateFromToolEvents(
    transcript.flatMap(row => row.events)
  );

  return transcript.flatMap(row => {
    if (row.role !== 'user' && row.role !== 'assistant') return [];
    // A draft is an internal checkpoint, not a response to the artist.
    if (
      row.role === 'assistant' &&
      row.clientMessageId?.startsWith('assistant:draft:')
    )
      return [];
    const parts: UIMessage['parts'] = row.content
      ? [{ type: 'text', text: row.content }]
      : [];
    for (const event of row.events) {
      const output = event.output;
      // Restore legacy auth cards from the same server record the claim uses.
      parts.push(
        toolEventToMessagePart(
          event.toolName === 'proposeNextStep' &&
            output &&
            typeof output === 'object'
            ? {
                ...event,
                output: { ...output, claimHandle: handle ?? undefined },
              }
            : event
        )
      );
    }
    const id = row.clientMessageId ?? row.id;
    const metadata =
      row.role === 'user' ? savedOnboardingStep(row.toolCalls) : undefined;
    return [{ id, role: row.role, parts, ...(metadata ? { metadata } : {}) }];
  });
}

/** A new onboarding context preserves all account, profile and payment records. */
export async function restartOwnedOnboardingConversation(
  userId: string
): Promise<void> {
  const [created] = await db
    .insert(chatConversations)
    .values({
      userId,
      sessionId: randomUUID(),
      title: 'Getting started',
    })
    .returning({ id: chatConversations.id });
  if (!created) throw new Error('Onboarding restart was not saved');
}
