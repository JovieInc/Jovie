import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as syncEmail } from '@/app/api/account/email/route';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { setupDatabaseBeforeAll } from '../setup-db';

/**
 * Outcome check for changing account email (JOV-14474).
 */

const session = vi.hoisted(() => ({
  userId: null as string | null,
  email: null as string | null,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: session.userId }),
}));
// The route reads the verified Better Auth session through next/headers,
// which only exists inside a request scope.
vi.mock('@/lib/auth/request-session', () => ({
  getRequestSession: async () =>
    session.userId
      ? {
          user: {
            id: `ba_${session.userId}`,
            email: session.email,
            emailVerified: true,
          },
          session: { id: `sess_${session.userId}` },
        }
      : null,
}));
vi.mock('@/lib/rate-limit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  checkAccountEmailRateLimit: vi.fn(async () => ({
    success: true,
    limit: 10,
    remaining: 9,
    reset: new Date(),
  })),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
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
});

async function createUser(): Promise<string> {
  const suffix = randomUUID().slice(0, 12);
  const [user] = await db
    .insert(users)
    .values({
      clerkId: `integration_email_${suffix}`,
      email: `before-${suffix}@example.com`,
      userStatus: 'active',
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  return user.id;
}

function postEmail(email: string): Request {
  return new Request('http://localhost/api/account/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

describe('change the account email (outcome)', () => {
  it('persists a valid email on the signed-in user only', async () => {
    const userId = await createUser();
    const bystanderId = await createUser();
    const nextEmail = `after-${randomUUID().slice(0, 8)}@example.com`;
    session.userId = userId;
    session.email = nextEmail;

    const response = await syncEmail(postEmail(nextEmail));
    expect(response.status).toBe(200);

    const [updated] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    expect(updated?.email).toBe(nextEmail);

    const [bystander] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, bystanderId));
    expect(bystander?.email).toMatch(/^before-/);
  });

  it('rejects invalid input and signed-out callers without changing email', async () => {
    const userId = await createUser();
    const before = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));

    session.userId = userId;
    session.email = before[0]?.email ?? null;
    const bad = await syncEmail(postEmail('not-an-email'));
    expect(bad.status).toBe(400);

    session.userId = null;
    const signedOut = await syncEmail(postEmail('still@example.com'));
    expect(signedOut.status).toBe(401);

    const [after] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    expect(after?.email).toBe(before[0]?.email);
  });
});
