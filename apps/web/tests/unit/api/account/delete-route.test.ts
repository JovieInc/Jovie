import { beforeEach, describe, expect, it } from 'vitest';
import {
  deletedBy,
  deletedFeedback,
  deletedOn,
  makeRequest,
  mockCheckAccountDeleteRateLimit,
  mockDbDelete,
  mockDbUpdate,
  mockDeleteAgentDrafts,
  mockDeleteBlobs,
  mockForgetSupportRecords,
  mockGetCachedAuth,
  mockInvalidateHandleCache,
  mockInvalidateProfileCache,
  mockWithDbSession,
  mockWithDbSessionTx,
  resetDeleteRouteMocks,
  selectResults,
} from './delete-route.test-utils';

describe('POST /api/account/delete', () => {
  beforeEach(() => {
    resetDeleteRouteMocks();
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

  it('asks for the company brain copy of deleted support mail to go too', async () => {
    selectResults.queue.push([{ id: 'user_1', deletedAt: null }]);
    deletedFeedback.rows = [{ id: 'mail_1', source: 'customer_voice_email' }];

    const { POST } = await import('@/app/api/account/delete/route');
    const response = await POST(makeRequest({ confirmation: 'DELETE' }));

    expect(response.status).toBe(200);
    expect(mockForgetSupportRecords).toHaveBeenCalledWith(deletedFeedback.rows);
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
    expect(deletedBy('chat_audit_log', 'user_1')).toBe(true);
    expect(deletedBy('chat_conversations', 'user_1')).toBe(true);
    expect(
      deletedOn('ba_verifications').some(
        call =>
          JSON.stringify((call.where as { values?: unknown }).values) ===
          JSON.stringify(['owner@example.com', '+15550100'])
      )
    ).toBe(true);
    expect(deletedBy('ba_users', 'ba_user_1')).toBe(true);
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
    expect(deletedOn('ba_users')).toHaveLength(0);
    expect(deletedOn('ba_verifications')).toHaveLength(0);
  });

  it('retries safely after a committed erasure without orphan verifications', async () => {
    // Fence already committed: link column survives, ba user row is gone.
    selectResults.queue.push([
      { id: 'user_1', deletedAt: new Date(0), betterAuthUserId: 'ba_user_1' },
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
    expect(deletedBy('ba_users', 'ba_user_1')).toBe(true);
    // No identifiers resolved, so no verification delete fires on retry.
    expect(deletedOn('ba_verifications')).toHaveLength(0);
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
