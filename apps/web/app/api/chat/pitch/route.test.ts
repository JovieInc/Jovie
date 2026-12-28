import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const userId = '00000000-0000-4000-8000-000000000001';
const profileId = '00000000-0000-4000-8000-000000000002';
const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  generatePitchDraft: vi.fn(),
  limit: vi.fn(),
  access: vi.fn(),
  paid: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        leftJoin: () => ({ leftJoin: () => ({ where: mocks.access }) }),
        innerJoin: () => ({ where: () => ({ limit: mocks.read }) }),
      }),
    }),
    update: () => ({
      set: (data: unknown) => ({
        where: () => ({ returning: () => mocks.write(data) }),
      }),
    }),
  },
}));
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: () => ({ userId }),
}));

vi.mock('@/lib/chat/account-context', () => ({
  resolveChatAccountContext: () => ({
    plan: 'pro',
    billingVerification: 'verified',
    isPro: mocks.paid(),
    planLimits: { booleans: { aiCanUseTools: true } },
  }),
}));
vi.mock('@/lib/chat/artist-context.server', () => ({
  fetchArtistContext: () => ({ artistRules: [] }),
}));
vi.mock('@/lib/chat/catalog-query', () => ({
  resolveChatRelease: () => ({ id: 'release', title: 'Rain' }),
}));

vi.mock('@/lib/flags/server', () => ({ checkGatesForUser: () => [false] }));
vi.mock('@/lib/rate-limit', () => ({
  generalLimiter: { limit: () => ({ success: true }) },
  checkAiChatRateLimitForPlan: mocks.limit,
}));
vi.mock('@/lib/services/pitch', () => ({
  buildPitchInput: () => ({}),
  generatePitchDraft: mocks.generatePitchDraft,
}));
const { POST } = await import('./route');
const current = { body: 'Rain falls. It is slow.', subjectLine: 'Rain' };
function message(count: number) {
  return [
    {
      id: 'id',
      profileId,
      calls: [
        {
          toolName: 'generateReleasePitch',
          toolCallId: 'call',
          state: 'succeeded',
          output: {
            success: true,
            releaseTitle: 'Rain',
            pitch: {
              ...current,
              body: 'Original',
              platform: 'spotify',
              target: 'playlist',
              destinationLabel: 'Spotify',
            },
            edits: { draft: { ...current, count } },
          },
        },
        { toolCallId: 'other' },
      ],
    },
  ];
}
function post(action: string | null = 'Shorter') {
  return POST(
    new NextRequest('https://example.test/api/chat/pitch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolCallId: 'call',
        key: 'draft',
        ...current,
        action: action ?? undefined,
      }),
    })
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue(message(5));
  mocks.write.mockResolvedValue([{ id: 'id' }]);
  mocks.access.mockResolvedValue([
    { userId, profileId, claimUserId: userId, claimRole: 'owner' },
  ]);
  mocks.paid.mockReturnValue(true);
  mocks.limit.mockResolvedValue({ success: true });
  mocks.generatePitchDraft.mockResolvedValue({
    pitch: { body: 'Rain falls.', subjectLine: 'Rain' },
  });
});
it('persists edits alongside the original and other events without charging quota', async () => {
  expect((await post(null)).ok).toBe(true);
  expect(mocks.write.mock.calls[0][0].toolCalls).toEqual(message(5)[0].calls);
  expect(mocks.limit).not.toHaveBeenCalled();
});
it('reserves the last slot before generation and refuses a seventh even after restoring', async () => {
  expect((await post()).ok).toBe(true);
  expect(mocks.write.mock.invocationCallOrder[0]).toBeLessThan(
    mocks.generatePitchDraft.mock.invocationCallOrder[0]
  );
  expect(mocks.write.mock.calls[1][0].toolCalls[0].output.edits.draft).toEqual({
    body: 'Rain falls.',
    subjectLine: 'Rain',
    count: 6,
  });
  mocks.read.mockResolvedValue(message(6));
  expect((await post()).status).toBe(429);
  expect(mocks.generatePitchDraft).toHaveBeenCalledOnce();
});
it('does not call the model without access, paid tools, quota or an atomic reservation', async () => {
  mocks.access.mockResolvedValueOnce([]);
  expect((await post()).status).toBe(404);
  mocks.paid.mockReturnValueOnce(false);
  expect((await post()).status).toBe(403);
  mocks.limit.mockResolvedValueOnce({ success: false });
  expect((await post()).status).toBe(429);
  mocks.write.mockResolvedValueOnce([]);
  expect((await post()).status).toBe(409);
  expect(mocks.generatePitchDraft).not.toHaveBeenCalled();
});
it('holds back an invented tour and keeps the current draft', async () => {
  mocks.generatePitchDraft.mockResolvedValue({
    pitch: { body: 'Rain is on tour.', subjectLine: 'Rain' },
  });
  expect((await post('Warmer')).status).toBe(502);
  expect(mocks.write).toHaveBeenCalledOnce();
  expect(mocks.write.mock.calls[0][0].toolCalls[0].output.edits.draft).toEqual({
    ...current,
    count: 6,
  });
});
