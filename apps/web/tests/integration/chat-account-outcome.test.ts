import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveChatAccountContext } from '@/lib/chat/account-context';
import {
  buildAccountStatusPayload,
  createAccountChatTools,
} from '@/lib/chat/account-tools';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for chat account tools (JOV-14474).
 */

const session = vi.hoisted(() => ({
  userId: null as string | null,
  email: null as string | null,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: session.userId }),
  getCachedCurrentUser: async () =>
    session.userId
      ? {
          id: session.userId,
          email: session.email,
          clerkId: null,
          name: 'Outcome Artist',
        }
      : null,
}));
vi.mock('@/lib/admin/roles', () => ({
  isAdmin: vi.fn(async () => false),
}));
vi.mock('@/lib/admin/mfa', () => ({
  hasRecentAdminMfaReverification: vi.fn(async () => false),
}));
vi.mock('@/lib/flags/server', () => ({
  getAppFlagValue: vi.fn(async () => true),
}));
vi.mock('@/lib/stripe/client', () => ({
  createBillingPortalSession: vi.fn(async () => ({
    url: 'https://billing.stripe.test/session/outcome',
  })),
}));

setupDatabaseBeforeAll();

const createdUserIds: string[] = [];

afterEach(async () => {
  session.userId = null;
  session.email = null;
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  createdUserIds.length = 0;
  vi.clearAllMocks();
});

async function createProUser(withStripe: boolean): Promise<string> {
  const suffix = randomUUID().slice(0, 12);
  session.email = `chat-account-${suffix}@example.com`;
  const [user] = await db
    .insert(users)
    .values({
      clerkId: `integration_chat_acct_${suffix}`,
      email: session.email,
      userStatus: 'active',
      plan: 'pro',
      isPro: true,
      stripeCustomerId: withStripe ? `cus_outcome_${suffix}` : null,
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  session.userId = user.id;
  return user.id;
}

type ToolExecute = (
  input?: Record<string, unknown>
) => Promise<Record<string, unknown>>;

describe('chat account tools (outcome)', () => {
  it('showAccountStatus reflects persisted plan and billing without leaking secrets', async () => {
    const userId = await createProUser(false);
    const ctx = await resolveChatAccountContext({ userId });
    const payload = buildAccountStatusPayload(ctx);

    expect(payload.plan).toBe('pro');
    expect(payload.billingVerification).toBe('verified');
    expect(payload.merchAccess.available).toBe(true);
    expect(JSON.stringify(payload)).not.toMatch(/cus_|sub_/);
    expect(payload).not.toHaveProperty('email');
  });

  it('showUsage returns weekly quota from the live limiter', async () => {
    const userId = await createProUser(false);
    const tools = createAccountChatTools(
      await resolveChatAccountContext({ userId })
    );
    const output = (await (tools.showUsage.execute as ToolExecute)({})) as {
      success?: boolean;
      usage?: { weeklyLimit: number; remaining: number };
    };

    expect(output.success).toBe(true);
    expect(output.usage?.weeklyLimit).toBeGreaterThan(0);
    expect(output.usage?.remaining).toBeGreaterThanOrEqual(0);
  });

  it('openBillingPortal falls back or opens Stripe from persisted customer id', async () => {
    const withoutStripe = await createProUser(false);
    const toolsFree = createAccountChatTools(
      await resolveChatAccountContext({ userId: withoutStripe })
    );
    const fallback = (await (
      toolsFree.openBillingPortal.execute as ToolExecute
    )({})) as { action?: string; url?: string };
    expect(fallback.success).toBe(true);
    expect(fallback.url).toContain('/settings/billing');

    const withStripe = await createProUser(true);
    const toolsPaid = createAccountChatTools(
      await resolveChatAccountContext({ userId: withStripe })
    );
    const portal = (await (toolsPaid.openBillingPortal.execute as ToolExecute)(
      {}
    )) as { url?: string };
    expect(portal.url).toBe('https://billing.stripe.test/session/outcome');
  });
});
