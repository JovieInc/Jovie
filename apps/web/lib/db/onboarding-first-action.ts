import 'server-only';

import { createHash } from 'node:crypto';
import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  isNotNull,
  isNull,
  ne,
  notLike,
  or,
} from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import {
  OV_CONVERSATION_TITLE_PREFIX,
  ownedConversationCondition,
} from '@/lib/chat/conversation-access';
import type { DbOrTransaction } from '@/lib/db';
import { recordOnboardingFirstActionReady } from '@/lib/db/onboarding-first-action-ready';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { deriveClaimedOnboardingStateFromMessageRows } from '@/lib/onboarding/claimed-state';
import { ONBOARDING_FIRST_ACTION_MESSAGE_ID } from '@/lib/onboarding/first-value';
import { buildWelcomeMessage } from '@/lib/services/onboarding/welcome-message';

interface WelcomeChatInput {
  readonly userId: string;
  readonly profileId: string;
  readonly displayName: string;
  readonly onboardingSessionId: string | null;
  readonly initialReply: string;
}

/**
 * Run inside the session transaction. The profile lock serializes bootstraps;
 * the existing message unique key keeps retries from duplicating the handoff.
 * Never replace the claimed transcript or attach another actor's conversation.
 */
interface FirstActionResult {
  readonly conversationId: string;
  readonly reused: boolean;
  readonly sourceReady: boolean;
  readonly sourceSupported: boolean;
  readonly updated: boolean;
}

export function ensureOnboardingFirstAction(
  tx: DbOrTransaction,
  input: WelcomeChatInput & { existingOnly: true }
): Promise<FirstActionResult | null>;
export function ensureOnboardingFirstAction(
  tx: DbOrTransaction,
  input: WelcomeChatInput
): Promise<FirstActionResult>;
export async function ensureOnboardingFirstAction(
  tx: DbOrTransaction,
  input: WelcomeChatInput & { existingOnly?: true }
): Promise<FirstActionResult | null> {
  await tx.execute(
    drizzleSql`SELECT ${creatorProfiles.id} FROM ${creatorProfiles} WHERE ${creatorProfiles.id} = ${input.profileId} FOR UPDATE`
  );

  const [handedOff] = await tx
    .select({
      id: chatConversations.id,
      messageId: chatMessages.id,
      content: chatMessages.content,
    })
    .from(chatConversations)
    .innerJoin(
      chatMessages,
      eq(chatMessages.conversationId, chatConversations.id)
    )
    .where(
      and(
        ownedConversationCondition({
          userId: input.userId,
          creatorProfileId: input.profileId,
          audience: 'customer',
        }),
        eq(chatMessages.clientMessageId, ONBOARDING_FIRST_ACTION_MESSAGE_ID),
        eq(chatMessages.role, 'assistant'),
        eq(chatMessages.assistantSource, 'script')
      )
    )
    .limit(1);

  if (input.existingOnly && !handedOff) return null;

  let conversationId = handedOff?.id;
  let reused = true;
  if (!conversationId) {
    const isClaimedChat = drizzleSql`${chatConversations.id}::text = (
      SELECT ${creatorProfiles.settings} #>> '{onboarding,claimedConversationId}'
      FROM ${creatorProfiles} WHERE ${creatorProfiles.id} = ${input.profileId}
    )`;
    const [candidate] = await tx
      .select({
        id: chatConversations.id,
        creatorProfileId: chatConversations.creatorProfileId,
      })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.userId, input.userId),
          or(
            isNull(chatConversations.title),
            notLike(chatConversations.title, `${OV_CONVERSATION_TITLE_PREFIX}%`)
          ),
          or(
            and(
              eq(chatConversations.creatorProfileId, input.profileId),
              or(
                isClaimedChat,
                isNotNull(chatConversations.sessionId),
                eq(chatConversations.title, 'Welcome to Jovie')
              )
            ),
            and(
              isNull(chatConversations.creatorProfileId),
              or(
                isClaimedChat,
                input.onboardingSessionId
                  ? eq(chatConversations.sessionId, input.onboardingSessionId)
                  : undefined
              )
            )
          )
        )
      )
      .orderBy(
        drizzleSql`CASE
          WHEN ${isClaimedChat} THEN 0
          WHEN ${chatConversations.sessionId} = ${input.onboardingSessionId} THEN 1
          WHEN ${chatConversations.sessionId} IS NOT NULL THEN 2
          ELSE 3 END`,
        desc(chatConversations.updatedAt),
        desc(chatConversations.id)
      )
      .limit(1);

    if (candidate?.creatorProfileId) {
      conversationId = candidate.id;
    } else if (candidate) {
      const [adopted] = await tx
        .update(chatConversations)
        .set({ creatorProfileId: input.profileId, updatedAt: new Date() })
        .where(
          and(
            eq(chatConversations.id, candidate.id),
            eq(chatConversations.userId, input.userId),
            isNull(chatConversations.creatorProfileId),
            or(
              isClaimedChat,
              input.onboardingSessionId
                ? eq(chatConversations.sessionId, input.onboardingSessionId)
                : undefined
            )
          )
        )
        .returning({ id: chatConversations.id });
      // A different active profile can race for the same orphan. Do not
      // append to a conversation this transaction did not actually adopt.
      conversationId = adopted?.id;
    }
    if (!conversationId) {
      const [created] = await tx
        .insert(chatConversations)
        .values({
          creatorProfileId: input.profileId,
          title: 'Welcome to Jovie',
          userId: input.userId,
        })
        .returning({ id: chatConversations.id });
      conversationId = created.id;
      reused = false;
    }
  }

  const rows = await tx
    .select({
      toolCalls: chatMessages.toolCalls,
      role: chatMessages.role,
      content: chatMessages.content,
    })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(200);
  // A claimed transcript may already contain the carried reply from before
  // this endpoint's stable keys existed. Preserve that user message as-is.
  if (
    input.initialReply &&
    !rows.some(row => row.role === 'user' && row.content === input.initialReply)
  ) {
    const replyKey = createHash('sha256')
      .update(input.initialReply)
      .digest('hex');
    await tx
      .insert(chatMessages)
      .values({
        conversationId,
        content: input.initialReply,
        role: 'user',
        clientMessageId: `onboarding:reply:${replyKey}`,
      })
      .onConflictDoNothing();
  }

  const { profileDraft } = deriveClaimedOnboardingStateFromMessageRows(
    rows.toReversed()
  );
  const access = await getExactProfileAccess(tx, input.userId, input.profileId);
  // The existing promotion composer is owner-only and release-specific.
  // A non-music goal or team member keeps the honest Work fallback.
  const canPromote =
    access.ok &&
    access.ownerUserId === input.userId &&
    (!profileDraft?.activeRole || profileDraft.activeRole === 'artist');
  const releases = canPromote
    ? await tx
        .select({ id: discogReleases.id, title: discogReleases.title })
        .from(discogReleases)
        .where(
          and(
            eq(discogReleases.creatorProfileId, input.profileId),
            isNull(discogReleases.deletedAt),
            ne(discogReleases.status, 'draft'),
            eq(discogReleases.sourceType, 'ingested')
          )
        )
        .orderBy(desc(discogReleases.id))
        .limit(2)
    : [];
  const content = buildWelcomeMessage({
    displayName: input.displayName,
    outcome: profileDraft?.outcome,
    release: releases.length === 1 ? releases[0] : null,
    hasMultipleReleases: releases.length > 1,
    workReason:
      !access.ok || access.ownerUserId !== input.userId
        ? 'access'
        : profileDraft?.activeRole && profileDraft.activeRole !== 'artist'
          ? 'role'
          : 'no_release',
  });
  const changed = handedOff?.content !== content;
  if (handedOff && changed) {
    // An import may finish after the first handoff. Refresh only our marked
    // continuation, preserving the original user/tool transcript and timestamp.
    await tx
      .update(chatMessages)
      .set({ content })
      .where(
        and(
          eq(chatMessages.id, handedOff.messageId),
          eq(chatMessages.conversationId, conversationId),
          eq(chatMessages.clientMessageId, ONBOARDING_FIRST_ACTION_MESSAGE_ID),
          eq(chatMessages.role, 'assistant'),
          eq(chatMessages.assistantSource, 'script')
        )
      );
  } else if (!handedOff) {
    const [persisted] = await tx
      .insert(chatMessages)
      .values({
        conversationId,
        role: 'assistant',
        content,
        clientMessageId: ONBOARDING_FIRST_ACTION_MESSAGE_ID,
        assistantSource: 'script',
        scriptLineKey: 'onboarding_first_action_v1',
      })
      .onConflictDoNothing()
      .returning({ id: chatMessages.id });
    if (!persisted) {
      // A client-controlled id collision must not become a false source offer
      // or cause us to overwrite an existing user message.
      throw new Error('Onboarding continuation did not persist');
    }
  }

  if (changed || input.initialReply) {
    await tx
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(eq(chatConversations.id, conversationId));
  }
  if (releases.length > 0) {
    await recordOnboardingFirstActionReady(tx, {
      userId: input.userId,
      profileId: input.profileId,
    });
  }
  return {
    conversationId,
    reused,
    sourceReady: releases.length > 0,
    sourceSupported: canPromote,
    updated: changed,
  };
}
