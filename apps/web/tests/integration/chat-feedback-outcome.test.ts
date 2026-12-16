import { randomUUID } from 'node:crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRequestCapabilityTool,
  createUseSkillTool,
} from '@/lib/chat/skills/tools';
import { submitChatFeedback } from '@/lib/chat/submit-feedback';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for chat feedback tools (JOV-14474).
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/customer-voice/after-response', () => ({
  runAfterResponse: vi.fn((task: () => Promise<void>) => {
    void task();
  }),
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  notifySlackFeedbackSubmission: vi.fn(async () => undefined),
}));
vi.mock('@/lib/ovie/linear-coordination', () => ({
  coordinateLinearWork: vi.fn(async () => ({ status: 'ok', receipt: {} })),
}));
vi.mock('@/lib/ovie/linear-coordination-live', () => ({
  createLiveLinearCoordinationDeps: vi.fn(() => ({})),
}));

setupDatabaseBeforeAll();

const createdUserIds: string[] = [];
const createdFeedbackIds: string[] = [];

afterEach(async () => {
  if (createdFeedbackIds.length > 0) {
    await db
      .delete(feedbackItems)
      .where(inArray(feedbackItems.id, createdFeedbackIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  createdFeedbackIds.length = 0;
  createdUserIds.length = 0;
});

async function createUser(): Promise<string> {
  const suffix = randomUUID().slice(0, 12);
  const [user] = await db
    .insert(users)
    .values({
      clerkId: `integration_feedback_${suffix}`,
      email: `feedback-${suffix}@example.com`,
      name: 'Feedback Artist',
      userStatus: 'active',
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  return user.id;
}

async function readLatestFeedback(userId: string) {
  const [row] = await db
    .select({
      id: feedbackItems.id,
      message: feedbackItems.message,
      source: feedbackItems.source,
      userId: feedbackItems.userId,
    })
    .from(feedbackItems)
    .where(eq(feedbackItems.userId, userId))
    .orderBy(desc(feedbackItems.createdAt))
    .limit(1);
  if (row?.id) createdFeedbackIds.push(row.id);
  return row;
}

type ToolExecute = (
  input: Record<string, unknown>
) => Promise<Record<string, unknown>>;

describe('chat feedback tools (outcome)', () => {
  it('submitFeedback persists a chat-sourced row for the signed-in user', async () => {
    const userId = await createUser();
    const message = 'The merch picker should remember my last source.';
    const saved = await submitChatFeedback({ clerkUserId: userId, message });
    expect(saved.success).toBe(true);

    const row = await readLatestFeedback(userId);
    expect(row?.source).toBe('chat');
    expect(row?.message).toBe(message);
    expect(row?.userId).toBe(userId);
  });

  it('requestCapability stores a standard capability request in feedbackItems', async () => {
    const userId = await createUser();
    const tool = createRequestCapabilityTool({
      clerkUserId: userId,
      founder: false,
      conversationId: null,
    });
    const requestText =
      'Let me schedule Instagram posts from chat for my next drop.';
    const output = (await (tool.execute as ToolExecute)({
      kind: 'capability',
      request: requestText,
    })) as { success?: boolean };

    expect(output.success).toBe(true);
    const row = await readLatestFeedback(userId);
    expect(row?.source).toBe('chat');
    expect(row?.message).toContain('Capability request:');
    expect(row?.message).toContain(requestText);
  });

  it('useSkill loads real steps for release-launch', async () => {
    const tool = createUseSkillTool({ paidPlan: false });
    const output = (await (tool.execute as ToolExecute)({
      name: 'release-launch',
    })) as { success?: boolean; steps?: string };
    expect(output.success).toBe(true);
    expect(output.steps).toMatch(/launch/i);
  });
});
