import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The waitlist receipt uses up the browser session. Approval or payment comes
 * later, so an admitted artist returns with a finished interview and no cookie.
 */
const h = vi.hoisted(() => ({
  userStatus: 'waitlist_approved' as string,
  sessionId: null as string | null,
  conversation: { id: 'conv-1' } as { id: string } | null,
  decision: 'waitlist' as string,
  proof: false,
  materialize: vi.fn(),
  activateTrial: vi.fn(),
  submitWaitlist: vi.fn(),
  clearCookie: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'user-1', sessionId: 'ba-1' }),
  getCachedCurrentUser: async () => null,
}));
vi.mock('@/lib/auth/session', () => ({
  getDbUser: async () => ({ id: 'user-1', userStatus: h.userStatus }),
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: async () => h.sessionId,
  clearOnboardingSessionCookie: h.clearCookie,
}));
vi.mock('@/lib/onboarding/finished-interview.server', () => ({
  findUnfinishedOnboardingConversation: async () => h.conversation,
}));
vi.mock('@/lib/onboarding/claim-profile', () => ({
  materializeClaimedOnboardingProfile: h.materialize,
}));
vi.mock('@/app/onboarding/actions/activate-trial', () => ({
  activateTrial: h.activateTrial,
}));
vi.mock('@/lib/waitlist/access-request', () => ({
  submitWaitlistAccessRequest: h.submitWaitlist,
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => true,
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  decideGoldenPathAdmissionForArtist: async () => ({ admit: false }),
  requiresProofBeforePublic: async () => h.proof,
}));
vi.mock('@/lib/analytics/signup-replay.server', () => ({
  linkOnboardingSessionReplaysToUser: async () => undefined,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/db', () => {
  const messages = () => [
    {
      toolCalls: [
        {
          schemaVersion: 2,
          toolCallId: 'decision-1',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind: h.decision, rationale: 'controlled', score: 30 },
          },
          uiHint: 'artifact',
        },
      ],
    },
  ];
  return {
    db: {
      select: (fields: Record<string, unknown>) => {
        const rows = 'toolCalls' in fields ? messages() : [];
        const ordered = Object.assign(Promise.resolve(rows), {
          limit: async () => rows,
        });
        return { from: () => ({ where: () => ({ orderBy: () => ordered }) }) };
      },
    },
  };
});

import { POST } from '@/app/api/onboarding/claim/route';

const claim = async () => {
  const res = await POST(
    new Request('http://localhost/api/onboarding/claim', { method: 'POST' })
  );
  return { status: res.status, body: await res.json() };
};

describe('POST /api/onboarding/claim for an artist admitted after their receipt', () => {
  beforeEach(() => {
    Object.assign(h, {
      userStatus: 'waitlist_approved',
      sessionId: null,
      conversation: { id: 'conv-1' },
      decision: 'waitlist',
      proof: false,
    });
    h.submitWaitlist.mockReset();
    h.activateTrial.mockReset().mockResolvedValue(true);
    h.materialize.mockReset().mockResolvedValue({
      profileId: 'profile-1',
      handle: 'artist',
      status: 'created',
    });
  });

  it.each([
    ['no session cookie', null],
    ['a used-up session cookie', 'sess-used'],
  ])('finishes sign-up with %s', async (_label, sessionId) => {
    h.sessionId = sessionId;

    const { status, body } = await claim();

    expect(status).toBe(200);
    expect(body).toMatchObject({
      alreadyClaimed: true,
      conversationId: 'conv-1',
      readyForCheckout: true,
    });
    expect(h.materialize).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        conversationId: 'conv-1',
        visibility: 'public',
      })
    );
    expect(h.submitWaitlist).not.toHaveBeenCalled();
    // Pricing and the terms promise every new account this trial.
    expect(h.activateTrial).toHaveBeenCalledExactlyOnceWith('user-1');
  });

  it('starts no trial when no account was opened', async () => {
    h.materialize.mockResolvedValue({
      profileId: null,
      handle: null,
      status: 'skipped',
    });

    await claim();

    expect(h.activateTrial).not.toHaveBeenCalled();
  });

  it('keeps the page private until an artist who needs proof has given it', async () => {
    h.proof = true;

    const { body } = await claim();

    expect(body).toMatchObject({ proofPending: true });
    expect(h.materialize).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'unproven' })
    );
  });

  it.each([
    ['is still waiting', { userStatus: 'waitlist_pending' }],
    ['is suspended', { userStatus: 'suspended' }],
    ['already finished sign-up', { conversation: null }],
    ['never finished the interview', { decision: 'needs_more_info' }],
  ])('does nothing for an account that %s', async (_label, state) => {
    Object.assign(h, state);

    await expect(claim()).resolves.toEqual({
      status: 200,
      body: { claimed: 0 },
    });
    expect(h.materialize).not.toHaveBeenCalled();
    expect(h.activateTrial).not.toHaveBeenCalled();
  });
});
