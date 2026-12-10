import { beforeEach, describe, expect, it, vi } from 'vitest';

import { baUsers, baVerifications } from '@/lib/db/schema/better-auth';
import { chatAuditLog, chatConversations } from '@/lib/db/schema/chat';

// ---- hoisted mocks ----
const mockGetCachedAuth = vi.hoisted(() => vi.fn());
const mockClerkClient = vi.hoisted(() => vi.fn());
const mockWithDbSession = vi.hoisted(() => vi.fn());
const mockWithDbSessionTx = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockCheckAccountDeleteRateLimit = vi.hoisted(() => vi.fn());
const mockInvalidateHandleCache = vi.hoisted(() => vi.fn());
const mockInvalidateProfileCache = vi.hoisted(() => vi.fn());
const mockDeleteBlobs = vi.hoisted(() => vi.fn());

const mockDeleteAgentDrafts = vi.hoisted(() => vi.fn());

vi.mock('@/lib/agent-acquisition/draft-purge.server', () => ({
  deleteAgentDraftsByIds: mockDeleteAgentDrafts,
}));

vi.mock('@vercel/blob', () => ({ del: mockDeleteBlobs }));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
}));

vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: mockClerkClient,
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSession: mockWithDbSession,
  withDbSessionTx: mockWithDbSessionTx,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/rate-limit', () => ({
  checkAccountDeleteRateLimit: mockCheckAccountDeleteRateLimit,
  createRateLimitHeaders: vi.fn(() => ({})),
}));

vi.mock('@/lib/onboarding/handle-availability-cache', () => ({
  invalidateHandleCache: mockInvalidateHandleCache,
}));

vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: mockInvalidateProfileCache,
}));

vi.mock('@/lib/http/headers', () => ({
  NO_STORE_HEADERS: {},
}));

vi.mock('@/lib/http/parse-json', () => ({
  parseJsonBody: vi.fn(async (request: Request) => {
    const body = await request.json();
    return { ok: true, data: body };
  }),
}));

// ---- Drizzle chain mock ----
// Each db method returns a chainable proxy that resolves to a configured value.
const selectResults = vi.hoisted(() => ({ queue: [] as unknown[] }));
/** Every tx.delete/db.delete `.where()` arg, recorded with its table. */
const deleteWhereCalls = vi.hoisted(
  () => [] as Array<{ table: unknown; where: unknown }>
);

function makeChain(resolveValue: unknown = undefined) {
  const chain: Record<string, unknown> = {};
  const proxy = new Proxy(chain, {
    get(_, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => void) =>
          Promise.resolve(resolveValue).then(resolve);
      }
      return vi.fn().mockReturnValue(proxy);
    },
  });
  return proxy;
}

const mockDbUpdate = vi.hoisted(() => vi.fn());
const mockDbDelete = vi.hoisted(() => vi.fn());

function makeDeleteChain(table: unknown) {
  const chain: Record<string, unknown> = {};
  const proxy = new Proxy(chain, {
    get(_, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => void) =>
          Promise.resolve(undefined).then(resolve);
      }
      if (prop === 'where') {
        return (where: unknown) => {
          deleteWhereCalls.push({ table, where });
          return proxy;
        };
      }
      return vi.fn().mockReturnValue(proxy);
    },
  });
  return proxy;
}

function makeTx() {
  return {
    select: vi.fn().mockImplementation(() => {
      const result =
        selectResults.queue.length > 0 ? selectResults.queue.shift() : [];
      return makeChain(result);
    }),
    update: mockDbUpdate.mockImplementation(() => makeChain()),
    delete: mockDbDelete.mockImplementation((table: unknown) =>
      makeDeleteChain(table)
    ),
  };
}

vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockImplementation(() => {
      const result =
        selectResults.queue.length > 0 ? selectResults.queue.shift() : [];
      return makeChain(result);
    }),
    delete: mockDbDelete.mockImplementation((table: unknown) =>
      makeDeleteChain(table)
    ),
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: { id: 'users.id', clerkId: 'users.clerkId' },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    userId: 'creatorProfiles.userId',
    usernameNormalized: 'creatorProfiles.usernameNormalized',
    settings: 'creatorProfiles.settings',
  },
}));

vi.mock('@/lib/db/schema/ios-push-devices', () => ({
  iosPushDevices: { userId: 'iosPushDevices.userId' },
}));

vi.mock('@/lib/db/schema/pre-save', () => ({
  preSaveTokens: { userId: 'preSaveTokens.userId' },
}));

vi.mock('@/lib/db/schema/feedback', () => ({
  feedbackItems: {
    userId: 'feedbackItems.userId',
    source: 'feedbackItems.source',
    context: 'feedbackItems.context',
  },
}));

vi.mock('@/lib/db/schema/suppression', () => ({
  emailSuppressions: { createdBy: 'emailSuppressions.createdBy' },
}));

vi.mock('@/lib/db/schema/chat', () => ({
  chatConversations: { userId: 'chatConversations.userId' },
  chatAuditLog: { userId: 'chatAuditLog.userId' },
}));

vi.mock('@/lib/db/schema/better-auth', () => ({
  baUsers: {
    id: 'baUsers.id',
    email: 'baUsers.email',
    phoneNumber: 'baUsers.phoneNumber',
  },
  baVerifications: { identifier: 'baVerifications.identifier' },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn((...values) => values),
  eq: vi.fn((a, b) => ({ field: a, value: b })),
  inArray: vi.fn((field, values) => ({ field, values })),
  sql: vi.fn(() => ({})),
}));

// ---- helpers ----
function makeRequest(body: unknown) {
  return new Request('http://localhost/api/account/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/account/delete', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    selectResults.queue = [];
    deleteWhereCalls.length = 0;

    mockGetCachedAuth.mockResolvedValue({ userId: 'clerk_user_1' });
    mockCheckAccountDeleteRateLimit.mockResolvedValue({ success: true });
    mockDeleteBlobs.mockResolvedValue(undefined);
    mockWithDbSession.mockImplementation(async (operation, options) =>
      operation(options?.clerkUserId ?? 'clerk_user_1')
    );
    mockWithDbSessionTx.mockImplementation(async (operation, options) =>
      operation(makeTx(), options?.clerkUserId ?? 'clerk_user_1')
    );
    mockClerkClient.mockResolvedValue({
      users: { deleteUser: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetCachedAuth.mockResolvedValue({ userId: null });

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(401);
    const json = await response.json();
    expect(json.error).toBe('Unauthorized');
  });

  it('returns 429 when rate-limited', async () => {
    mockCheckAccountDeleteRateLimit.mockResolvedValue({
      success: false,
      reason: 'Too many requests',
    });

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(429);
  });

  it('returns 400 when confirmation text is wrong', async () => {
    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'WRONG' }));

    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error).toContain('DELETE');
  });

  it('returns 404 when user not found', async () => {
    selectResults.queue.push([]);

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(404);
    expect(mockWithDbSession).toHaveBeenCalledTimes(1);
    expect(mockWithDbSessionTx).not.toHaveBeenCalled();
  });

  it('scopes RLS to existence check then delete transaction (JOV-3048)', async () => {
    selectResults.queue.push([{ id: 'user_1', deletedAt: null }]);
    selectResults.queue.push([]);
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);

    const { POST } = await import('@/app/api/account/delete/route');
    await POST(makeRequest({ confirmation: 'DELETE' }));

    // existence check + agent-draft id lookup (drafts are deleted outside RLS)
    expect(mockWithDbSession).toHaveBeenCalledTimes(2);
    expect(mockDeleteAgentDrafts).toHaveBeenCalledWith([]);
    expect(mockWithDbSessionTx).toHaveBeenCalledTimes(2);
    expect(mockWithDbSession.mock.invocationCallOrder[0]).toBeLessThan(
      mockWithDbSessionTx.mock.invocationCallOrder[0]
    );
    expect(mockWithDbSession).toHaveBeenCalledWith(expect.any(Function), {
      clerkUserId: 'clerk_user_1',
    });
    expect(mockWithDbSessionTx).toHaveBeenCalledWith(expect.any(Function), {
      clerkUserId: 'clerk_user_1',
    });
  });

  it('retries idempotently when account was partially deleted', async () => {
    selectResults.queue.push([{ id: 'user_1', deletedAt: new Date() }]);
    selectResults.queue.push([]);
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.success).toBe(true);
    // profiles/pre-save/push/feedback/suppressions + chat audit + conversations
    expect(mockDbDelete).toHaveBeenCalledTimes(7);
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it('successfully deletes user and all associated data', async () => {
    // First select: find user by clerkId
    selectResults.queue.push([{ id: 'user_1', deletedAt: null }]);
    // Second select: retained founder-review media lookup.
    selectResults.queue.push([]);
    // Third select: find creator profiles for handle cache invalidation
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.success).toBe(true);

    // Verify the erasure fence is committed before dependent-row cleanup.
    expect(mockDbDelete).toHaveBeenCalledTimes(7);
    expect(mockDbUpdate).toHaveBeenCalled();
    expect(mockDbUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      mockDbDelete.mock.invocationCallOrder[0]
    );

    // Verify handle cache was invalidated
    expect(mockInvalidateHandleCache).toHaveBeenCalledWith('testartist');

    // Verify profile ISR cache was invalidated
    expect(mockInvalidateProfileCache).toHaveBeenCalledWith('testartist');
  });

  it('erases the linked Better Auth identity, pending verifications, and chat history', async () => {
    selectResults.queue.push([
      { id: 'user_1', deletedAt: null, betterAuthUserId: 'ba_user_1' },
    ]);
    selectResults.queue.push([]); // founder review rows
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);
    selectResults.queue.push([
      { email: 'owner@example.com', phoneNumber: '+15550100' },
    ]); // pre-delete ba user identifiers

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);

    // 5 app deletes + chat audit + conversations + verifications + ba user
    expect(mockDbDelete).toHaveBeenCalledTimes(9);
    expect(deleteWhereCalls).toContainEqual({
      table: chatAuditLog,
      where: { field: 'chatAuditLog.userId', value: 'user_1' },
    });
    expect(deleteWhereCalls).toContainEqual({
      table: chatConversations,
      where: { field: 'chatConversations.userId', value: 'user_1' },
    });
    expect(deleteWhereCalls).toContainEqual({
      table: baVerifications,
      where: {
        field: 'baVerifications.identifier',
        values: ['owner@example.com', '+15550100'],
      },
    });
    expect(deleteWhereCalls).toContainEqual({
      table: baUsers,
      where: { field: 'baUsers.id', value: 'ba_user_1' },
    });
  });

  it('skips Better Auth erasure when no identity row is linked', async () => {
    selectResults.queue.push([
      { id: 'user_1', deletedAt: null, betterAuthUserId: null },
    ]);
    selectResults.queue.push([]);
    selectResults.queue.push([]);
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(mockDbDelete).toHaveBeenCalledTimes(7);
    expect(
      deleteWhereCalls.filter(({ table }) => table === baUsers)
    ).toHaveLength(0);
    expect(
      deleteWhereCalls.filter(({ table }) => table === baVerifications)
    ).toHaveLength(0);
  });

  it('retries safely after a committed erasure without orphan verifications', async () => {
    // Fence already committed: link column survives, ba user row is gone.
    selectResults.queue.push([
      { id: 'user_1', deletedAt: new Date(), betterAuthUserId: 'ba_user_1' },
    ]);
    selectResults.queue.push([]);
    selectResults.queue.push([]);
    selectResults.queue.push([]);
    selectResults.queue.push([]); // pre-delete ba user lookup: already deleted

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.success).toBe(true);
    // Fence is not re-applied; identity delete still targets the linked id.
    expect(mockDbUpdate).not.toHaveBeenCalled();
    expect(deleteWhereCalls).toContainEqual({
      table: baUsers,
      where: { field: 'baUsers.id', value: 'ba_user_1' },
    });
    // No identifiers resolved, so no verification delete fires on retry.
    expect(
      deleteWhereCalls.filter(({ table }) => table === baVerifications)
    ).toHaveLength(0);
  });

  it('deletes retained founder audio before removing its database lookup', async () => {
    const { buildStoredFounderReviewContext, CreateFounderReviewSchema } =
      await import('@/lib/founder-review/contract');
    const blobUrl =
      'https://store.private.blob.vercel-storage.com/founder-review.webm';
    const review = CreateFounderReviewSchema.parse({
      sessionId: '11111111-1111-4111-8111-111111111111',
      segmentId: '22222222-2222-4222-8222-222222222222',
      target: {
        type: 'inbox-card',
        id: '33333333-3333-4333-8333-333333333333',
        title: 'Review thumbnail',
        sourceKind: 'youtube.thumbnail_candidate',
        category: 'suggestion',
      },
      decision: 'approved',
      transcript: 'Increase subject scale.',
      typedText: '',
      transcription: {
        provider: 'web-speech',
        status: 'complete',
        errorCode: null,
      },
      recording: {
        startedAt: '2026-09-01T18:00:00.000Z',
        endedAt: '2026-09-01T18:00:08.000Z',
        initiatedBy: 'button',
        status: 'captured-retained',
        retention: 'audio-and-transcript',
        durationMs: 8_000,
        media: {
          blobUrl,
          pathname: 'founder-inbox-reviews/user/session/segment/review.webm',
          contentType: 'audio/webm',
          sha256: 'a'.repeat(64),
          byteSize: 1_024,
          durationMs: 8_000,
        },
      },
      consent: {
        disclosureVersion: 1,
        contentUse: 'not-allowed',
        capturedAt: '2026-09-01T18:00:08.000Z',
      },
    });
    selectResults.queue.push([{ id: 'user_1', deletedAt: null }]);
    selectResults.queue.push([
      {
        context: buildStoredFounderReviewContext({
          review,
          pathname: '/app',
          userAgent: 'Ovie Desktop',
          capturedAt: '2026-09-01T18:00:08.000Z',
        }),
      },
    ]);
    selectResults.queue.push([]); // agent draft ids
    selectResults.queue.push([{ usernameNormalized: 'testartist' }]);

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(mockDeleteBlobs).toHaveBeenCalledWith([blobUrl]);
    expect(mockDeleteBlobs.mock.invocationCallOrder[0]).toBeLessThan(
      mockWithDbSessionTx.mock.invocationCallOrder[1]
    );
  });
});
