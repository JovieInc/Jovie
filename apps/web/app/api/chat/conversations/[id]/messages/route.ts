import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { gateway, generateText } from '@/lib/ai/sdk';
import { buildAiTelemetry } from '@/lib/ai/telemetry';
import { getSessionContext } from '@/lib/auth/session';
import { ownedConversationCondition } from '@/lib/chat/conversation-access';
import { sanitizeConversationTitle } from '@/lib/chat/title';
import { conversationTitleSource } from '@/lib/chat/title-source';
import {
  type ChatPersistenceMessage,
  chatPersistenceBatchSchema,
  chatPersistenceMessageSchema,
} from '@/lib/chat/tool-events';
import { TITLE_MODEL } from '@/lib/constants/ai-models';
import { db } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { captureError } from '@/lib/error-tracking';
import { NO_CACHE_HEADERS } from '@/lib/http/headers';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { userAiGenerationLimiter } from '@/lib/rate-limit/user-cost-limiters';
import { logger } from '@/lib/utils/logger';
import { getSessionErrorResponse } from '../../../session-error-response';

export const runtime = 'nodejs';

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * Auto-generate a conversation title using a cheap AI model via the AI gateway.
 * Falls back to truncating the first user message on failure.
 * Uses a guarded UPDATE (isNull check) to prevent race conditions.
 */
async function maybeGenerateTitle(
  conversationId: string,
  messages: ChatPersistenceMessage[],
  identity: { userId: string; creatorProfileId: string }
): Promise<void> {
  const userMessage = messages.find(m => m.role === 'user');
  const { text: titleSource, deterministic } = conversationTitleSource(
    userMessage?.content
  );
  if (!titleSource) return;

  const saveTitle = (title: string) =>
    db
      .update(chatConversations)
      .set({ title })
      .where(
        and(
          ownedConversationCondition({
            conversationId,
            userId: identity.userId,
            creatorProfileId: identity.creatorProfileId,
            audience: 'customer',
          }),
          isNull(chatConversations.title)
        )
      );
  if (deterministic) {
    await saveTitle(titleSource);
    return;
  }

  try {
    // Per-account AI budget (JOV-17313): over budget degrades to the fallback.
    const budget = await userAiGenerationLimiter.limit(identity.userId);
    if (!budget.success) throw new Error('AI title rate limit reached');
    const context = messages
      .map(m => {
        const content = conversationTitleSource(m.content).text;
        return content ? `${m.role}: ${content}` : null;
      })
      .filter((line): line is string => line !== null)
      .join('\n');

    const { text } = await generateText({
      model: gateway(TITLE_MODEL),
      system:
        'Generate a short, descriptive title (2-6 words) for this conversation. Return only the title text, no quotes or extra punctuation.',
      prompt: context,
      maxOutputTokens: 30,
      abortSignal: AbortSignal.timeout(5000),
      experimental_telemetry: buildAiTelemetry({
        functionId: 'jovie-chat-title',
        identity: {
          userId: identity?.userId,
          sessionId: conversationId,
        },
      }),
    });

    const title = sanitizeConversationTitle(text);

    if (!title) throw new Error('Empty title generated');

    await saveTitle(title);
  } catch (error) {
    logger.error('AI title generation failed, using fallback:', error);
    const fallback = sanitizeConversationTitle(titleSource, 50);
    if (!fallback) return;
    await saveTitle(fallback);
  }
}

/**
 * POST /api/chat/conversations/[id]/messages
 * Add one or more messages to a conversation
 * Supports both single message and batch insert
 */
export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { id: conversationId } = await params;
    const { user, profile } = await getSessionContext({
      requireProfile: true,
    });

    if (!profile) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    // Verify the conversation belongs to the user's profile
    const [conversation] = await db
      .select({
        id: chatConversations.id,
        title: chatConversations.title,
      })
      .from(chatConversations)
      .where(
        ownedConversationCondition({
          conversationId,
          userId: user.id,
          creatorProfileId: profile.id,
          audience: 'customer',
        })
      )
      .limit(1);

    if (!conversation) {
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    // Try to parse as batch first, then as single message
    const batchResult = chatPersistenceBatchSchema.safeParse(body);
    const singleResult = chatPersistenceMessageSchema.safeParse(body);

    let messagesToInsert: ChatPersistenceMessage[];

    if (batchResult.success) {
      messagesToInsert = batchResult.data.messages;
    } else if (singleResult.success) {
      messagesToInsert = [singleResult.data];
    } else {
      const validationError =
        isRecord(body) && Array.isArray(body.messages)
          ? batchResult.error
          : singleResult.error;
      logger.warn(
        'Rejected invalid chat message payload',
        {
          conversationId,
          issueCount: validationError.issues.length,
        },
        'chat-messages'
      );
      return NextResponse.json(
        { error: 'Invalid message format', details: validationError.issues },
        { status: 400, headers: NO_CACHE_HEADERS }
      );
    }

    // Insert all messages
    const insertedMessages = await db
      .insert(chatMessages)
      .values(
        messagesToInsert.map(msg => ({
          conversationId,
          clientMessageId: msg.clientMessageId ?? null,
          role: msg.role,
          content: msg.content,
          toolCalls: msg.toolCalls ?? null,
        }))
      )
      .onConflictDoNothing({
        target: [chatMessages.conversationId, chatMessages.clientMessageId],
        where: drizzleSql`${chatMessages.clientMessageId} IS NOT NULL`,
      })
      .returning();

    // Update conversation's updatedAt timestamp
    await db
      .update(chatConversations)
      .set({ updatedAt: new Date() })
      .where(eq(chatConversations.id, conversationId));

    // Auto-generate title with AI using after() for reliable background execution.
    // Return titlePending so the client can poll for the generated title.
    const hasUserMessage = messagesToInsert.some(m => m.role === 'user');
    const titlePending = hasUserMessage && !conversation.title;

    if (titlePending) {
      scheduleAfter(async () => {
        try {
          await maybeGenerateTitle(conversationId, messagesToInsert, {
            userId: user.id,
            creatorProfileId: profile.id,
          });
        } catch (error) {
          logger.error('Title generation error:', error);
        }
      });
    }

    return NextResponse.json(
      { messages: insertedMessages, titlePending },
      { status: 201, headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    logger.error('Error adding message:', error);

    const sessionErrorResponse = getSessionErrorResponse(
      error,
      NO_CACHE_HEADERS
    );
    if (sessionErrorResponse) {
      return sessionErrorResponse;
    }

    await captureError('Chat messages fetch failed', error, {
      route: '/api/chat/conversations/[id]/messages',
      method: 'POST',
    });

    return NextResponse.json(
      { error: 'Failed to add message' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
