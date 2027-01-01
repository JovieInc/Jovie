import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { resolveChatAccountContext } from '@/lib/chat/account-context';
import { fetchArtistContext } from '@/lib/chat/artist-context.server';
import { resolveChatRelease } from '@/lib/chat/catalog-query';
import { chatToolSchema } from '@/lib/chat/strict-schema';
import { canUsePaidChatTools } from '@/lib/chat/tool-access';
import { PERSISTED_TOOL_OUTPUT_MAX_BYTES } from '@/lib/chat/tool-output-cap';
import { withoutDashes } from '@/lib/copy/outbound-floor';
import { db } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { checkGatesForUser } from '@/lib/flags/server';
import { checkAiChatRateLimitForPlan, generalLimiter } from '@/lib/rate-limit';
import { buildPitchInput, generatePitchDraft } from '@/lib/services/pitch';
import { rewriteInstructions } from '@/lib/services/pitch/prompts';
import {
  assertGroundedRewrite,
  reserveRewrite,
} from '@/lib/services/pitch/rewrite';
import {
  type PitchEdit,
  pitchOptions,
  REWRITES,
} from '@/lib/services/pitch/sheet';

const requestSchema = chatToolSchema({
  toolCallId: z.string().min(1).max(256),
  key: z.enum(['draft', 'spotify', 'appleMusic', 'amazon', 'generic']),
  subjectLine: z.string().max(500).nullable(),
  body: z.string().max(8000),
  action: z.enum(REWRITES).optional(),
});
const text = { subjectLine: z.string().nullable(), body: z.string() };
const stored = z.looseObject({
  success: z.literal(true),
  releaseTitle: z.string().optional(),
  releaseId: z.string().optional(),
  pitch: z
    .looseObject({
      ...text,
      target: z.string(),
      platform: z.string().nullable(),
      destinationLabel: z.string(),
    })
    .optional(),
  pitches: z
    .looseObject({
      spotify: z.string(),
      appleMusic: z.string(),
      amazon: z.string(),
      generic: z.string(),
    })
    .optional(),
  edits: z
    .record(
      z.string(),
      z.object({ ...text, count: z.number().int().nonnegative() })
    )
    .optional(),
});
function fail(status: number, count?: number) {
  return Response.json({ count }, { status });
}

export const POST = defineRoute(
  {
    route: '/api/chat/pitch',
    access: signedInAccess(),
    rateLimit: async ({ auth }) =>
      (await generalLimiter.limit(auth.userId)).success ? null : fail(429),
    body: {
      schema: requestSchema,
      maxBodySize: 32768,
      redactParseErrors: true,
    },
  },
  async ({ request, auth: { userId }, body: payload }) => {
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return fail(415);
    const { toolCallId, key, subjectLine, body, action } = payload;
    const match = {
      toolCallId,
      toolName: 'generateReleasePitch',
      state: 'succeeded',
    };
    const [row] = await db
      .select({
        id: chatMessages.id,
        calls: chatMessages.toolCalls,
        conversationId: chatMessages.conversationId,
        profileId: chatConversations.creatorProfileId,
      })
      .from(chatMessages)
      .innerJoin(
        chatConversations,
        eq(chatMessages.conversationId, chatConversations.id)
      )
      .where(
        and(
          eq(chatConversations.userId, userId),
          eq(chatMessages.role, 'assistant'),
          drizzleSql`${chatMessages.toolCalls} @> ${JSON.stringify([match])}::jsonb`
        )
      )
      .limit(1);
    if (
      !row?.profileId ||
      !Array.isArray(row.calls) ||
      !(await getExactProfileAccess(db, userId, row.profileId)).ok
    )
      return fail(404);
    const calls: unknown[] = row.calls;
    const index = calls.findIndex(
      call =>
        call != null &&
        typeof call === 'object' &&
        'toolCallId' in call &&
        call.toolCallId === toolCallId
    );
    const event = z
      .looseObject({
        toolName: z.literal('generateReleasePitch'),
        state: z.literal('succeeded'),
        output: stored,
      })
      .safeParse(calls[index]);
    if (!event.success) return fail(404);
    const output = event.data.output;
    const option = pitchOptions(output).find(item => item.key === key);
    if (!option) return fail(404);
    const count = option.edit?.count ?? 0;
    // Compare the entire snapshot so concurrent tabs cannot spend the same
    // reservation or overwrite an adjacent tool result during generation.
    let snapshot = calls;
    async function save(edit: PitchEdit) {
      const next = { ...output, edits: { ...output.edits, [key]: edit } };
      if (
        new TextEncoder().encode(JSON.stringify(next)).length >
        PERSISTED_TOOL_OUTPUT_MAX_BYTES
      )
        return false;
      const updated = snapshot.with(index, { ...event.data, output: next });
      const [saved] = await db
        .update(chatMessages)
        .set({ toolCalls: updated })
        .where(
          and(eq(chatMessages.id, row.id), eq(chatMessages.toolCalls, snapshot))
        )
        .returning({ id: chatMessages.id });
      if (saved) snapshot = updated;
      return Boolean(saved);
    }
    const draft = { subjectLine, body, count };
    if (!action) return (await save(draft)) ? Response.json(draft) : fail(409);
    const reserved = reserveRewrite(count);
    if (!reserved) return fail(429, count);
    if (
      !option.destination ||
      !body.trim() ||
      body.length > 2000 ||
      (subjectLine?.length ?? 0) > 120
    )
      return fail(422, count);
    const [account, [disabled]] = await Promise.all([
      resolveChatAccountContext({ userId }),
      checkGatesForUser(userId, [
        { key: 'ai_chat_disabled', defaultValue: false },
      ]),
    ]);
    if (disabled || !canUsePaidChatTools(account)) return fail(403, count);
    const release = await resolveChatRelease(row.profileId, [], {
      releaseTitle: output.releaseTitle,
      releaseId: output.releaseId,
      match: 'exact',
    });
    if (!release) return fail(404, count);
    const [artist, input] = await Promise.all([
      fetchArtistContext(row.profileId, userId),
      buildPitchInput(row.profileId, release.id),
    ]);
    if (!artist) return fail(403, count);
    if (!(await checkAiChatRateLimitForPlan(userId, account.plan)).success)
      return fail(429, count);
    if (!(await save({ ...draft, count: reserved }))) return fail(409);
    try {
      const { pitch } = await generatePitchDraft({
        input,
        destination: {
          ...option.destination,
          characterLimit: option.limit ?? option.destination.characterLimit,
        },
        artistRules: artist.artistRules,
        identity: { userId, sessionId: row.conversationId },
        instructions: rewriteInstructions(action, draft, release.title),
      });
      const source = withoutDashes(
        [subjectLine, body, release.title].join('\n')
      );
      assertGroundedRewrite(source, pitch.body);
      if (pitch.subjectLine) assertGroundedRewrite(source, pitch.subjectLine);
      if (
        pitch.body === body ||
        (action === 'Shorter' && pitch.body.length >= body.length)
      )
        return fail(422, reserved);
      const edit = {
        body: pitch.body,
        subjectLine: pitch.subjectLine,
        count: reserved,
      };
      return (await save(edit)) ? Response.json(edit) : fail(409, reserved);
    } catch {
      return fail(502, reserved);
    }
  }
);
