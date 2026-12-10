import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/account/email/route';

const mockGetRequestSession = vi.hoisted(() => vi.fn());
const mockWithDbSession = vi.hoisted(() =>
  vi.fn(async (callback: (userId: string) => Promise<Response>) =>
    callback('user_123')
  )
);
const mockCheckAccountEmailRateLimit = vi.hoisted(() => vi.fn());

const dbMock = vi.hoisted(() => {
  const limit = vi.fn();
  const whereSelect = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where: whereSelect }));
  const select = vi.fn(() => ({ from }));
  const whereUpdate = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(() => ({ where: whereUpdate }));
  const update = vi.fn(() => ({ set }));
  return { select, from, whereSelect, limit, update, set, whereUpdate };
});

vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
}));

vi.mock('@/lib/auth/request-session', () => ({
  getRequestSession: mockGetRequestSession,
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSession: mockWithDbSession,
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.name === 'UnauthorizedSessionError',
}));

vi.mock('@/lib/rate-limit', () => ({
  checkAccountEmailRateLimit: mockCheckAccountEmailRateLimit,
  createRateLimitHeaders: vi.fn(() => ({})),
  getClientIP: vi.fn(() => '203.0.113.1'),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: dbMock.select,
    update: dbMock.update,
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: { id: 'id', email: 'email', betterAuthUserId: 'betterAuthUserId' },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

const SESSION_EMAIL = 'artist@example.com';

function verifiedSession(email = SESSION_EMAIL, emailVerified = true) {
  return {
    user: {
      id: 'ba_user_123',
      email,
      emailVerified,
      name: 'Artist',
    },
    session: { id: 'sess_123' },
  };
}

function requestWith(body?: unknown) {
  return new NextRequest('http://localhost/api/account/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('POST /api/account/email session binding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckAccountEmailRateLimit.mockResolvedValue({
      success: true,
      limit: 5,
      remaining: 4,
      reset: new Date(1_700_000_000_000),
    });
    mockGetRequestSession.mockResolvedValue(verifiedSession());
    dbMock.limit.mockResolvedValue([
      {
        id: 'user_123',
        email: 'old@example.com',
        betterAuthUserId: 'ba_user_123',
      },
    ]);
  });

  it('returns 400 and does not write when the body email does not match the session', async () => {
    const response = await POST(requestWith({ email: 'victim@example.com' }));

    expect(response.status).toBe(400);
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(mockWithDbSession).not.toHaveBeenCalled();
  });

  it('returns 403 and does not write when the session email is unverified', async () => {
    mockGetRequestSession.mockResolvedValue(
      verifiedSession(SESSION_EMAIL, false)
    );

    const response = await POST(requestWith({ email: SESSION_EMAIL }));

    expect(response.status).toBe(403);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(mockWithDbSession).not.toHaveBeenCalled();
  });

  it('writes the normalized session email when the body matches ignoring case', async () => {
    const response = await POST(requestWith({ email: 'Artist@Example.com' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(dbMock.set).toHaveBeenCalledWith(
      expect.objectContaining({ email: SESSION_EMAIL })
    );
    expect(dbMock.set).not.toHaveBeenCalledWith(
      expect.objectContaining({ email: 'Artist@Example.com' })
    );
  });

  it('writes the normalized session email when the body is omitted', async () => {
    const response = await POST(requestWith());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(dbMock.set).toHaveBeenCalledWith(
      expect.objectContaining({ email: SESSION_EMAIL })
    );
  });

  it('returns 401 and does not write when the request is unauthenticated', async () => {
    mockGetRequestSession.mockResolvedValue(null);

    const response = await POST(requestWith({ email: SESSION_EMAIL }));

    expect(response.status).toBe(401);
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(mockWithDbSession).not.toHaveBeenCalled();
  });

  it('does not write when the stored email already matches the session', async () => {
    dbMock.limit.mockResolvedValue([
      {
        id: 'user_123',
        email: 'Artist@Example.com',
        betterAuthUserId: 'ba_user_123',
      },
    ]);

    const response = await POST(requestWith());

    expect(response.status).toBe(200);
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it('does not write the session email onto a different app user', async () => {
    dbMock.limit.mockResolvedValue([
      {
        id: 'user_123',
        email: 'old@example.com',
        betterAuthUserId: 'ba_other',
      },
    ]);

    const response = await POST(requestWith());

    expect(response.status).toBe(403);
    expect(dbMock.update).not.toHaveBeenCalled();
  });
});
