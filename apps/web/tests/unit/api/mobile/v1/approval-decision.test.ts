import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/mobile/v1/approvals/[id]/decision/route';
import { profileApprovalFixture } from '@/lib/approvals/__tests__/queue.test-utils';
import {
  APPROVAL_CONTRACT,
  APPROVAL_RISKS,
  isGuardedRisk,
} from '@/lib/approvals/contract';
import * as profileApprovalDecision from '@/lib/approvals/profile-approval-decision.server';
import type { QueuedApproval } from '@/lib/approvals/queue';
import { OviePrivacyLockError } from '@/lib/ovie/privacy-lock/server';

const mocks = vi.hoisted(() => ({
  resolveProfile: vi.fn(),
  isAdmin: vi.fn(),
  authorizeFounder: vi.fn(),
  assertPrivacyUnlocked: vi.fn(),
  listOpen: vi.fn(),
  find: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  recordAction: vi.fn(),
  refill: vi.fn(),
  sourceDecision: vi.fn(),
  linearDecision: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/mobile/ready-profile-route', () => ({
  resolveMobileReadyProfile: mocks.resolveProfile,
}));
vi.mock('@/lib/admin/roles', () => ({ isAdmin: mocks.isAdmin }));
vi.mock('@/lib/ovie/summer-founder-auth', () => ({
  authorizeFounderSummerUser: mocks.authorizeFounder,
}));
vi.mock('@/lib/approvals/queue-store.server', () => ({
  dbApprovalQueueStore: { get: mocks.find, listOpen: mocks.listOpen },
}));
vi.mock('@/lib/approvals/queue.server', () => ({
  approvalQueue: {
    claim: mocks.claim,
    release: mocks.release,
    recordAction: mocks.recordAction,
    refill: mocks.refill,
    listOpen: mocks.listOpen,
  },
}));
vi.mock('@/lib/ovie/founder-approval-deciders.server', () => ({
  FOUNDER_APPROVAL_DECIDERS: {
    summer: mocks.sourceDecision,
    linear: mocks.linearDecision,
  },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/ovie/privacy-lock/server', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/ovie/privacy-lock/server')>();
  return { ...actual, assertOviePrivacyUnlocked: mocks.assertPrivacyUnlocked };
});

const approval: QueuedApproval = profileApprovalFixture;

const queuedTaste: QueuedApproval = {
  ...approval,
  id: '38b825bb-9371-4ca8-b9aa-5da61c54f2e3',
  workspace: 'ov',
  recipientUserId: 'ov:founder',
  itemType: 'ov.summer.card',
  source: 'summer',
  sourceRef: 'sc_fixture',
  revision: 'a'.repeat(32),
  payload: { kind: 'taste', idempotencyKey: 'fixture-taste' },
  claimedBy: null,
};

function decide(
  body: Record<string, unknown> = {},
  options: {
    workspace?: string;
    bearer?: boolean;
    id?: string;
  } = {}
) {
  const id = options.id ?? queuedTaste.id;
  const workspace = options.workspace ?? 'ov';
  const request = new NextRequest(
    `https://jov.ie/api/mobile/v1/approvals/${id}/decision?workspace=${workspace}`,
    {
      method: 'POST',
      headers: {
        ...(options.bearer === false
          ? {}
          : { authorization: 'Bearer test-session' }),
        'content-type': 'application/json',
        cookie: 'unrelated=browser',
      },
      body: JSON.stringify({
        decision: 'approve',
        via: 'app',
        revision: queuedTaste.revision,
        ...body,
      }),
    }
  );
  return POST(request, { params: Promise.resolve({ id }) });
}

describe('POST /api/mobile/v1/approvals/[id]/decision', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.resolveProfile.mockResolvedValue({
      ok: true,
      context: { clerkUserId: 'operator-1', sessionId: 'native-session-1' },
    });
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('authorized');
    mocks.find.mockResolvedValue(queuedTaste);
    mocks.claim.mockResolvedValue(queuedTaste);
    mocks.release.mockResolvedValue(true);
    mocks.listOpen.mockResolvedValue([]);
    mocks.sourceDecision.mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
    });
    mocks.recordAction.mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
      open: [],
    });
  });

  it('returns the same native observation contract from the existing queue after one scoped decision', async () => {
    const next = { ...queuedTaste, id: '79a98840-698f-4063-8cfe-1eb008166033' };
    mocks.recordAction.mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
      open: [next],
    });
    const response = await decide({ risk: 'anything', actorUserId: 'spoofed' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.assertPrivacyUnlocked).toHaveBeenCalledExactlyOnceWith({
      userId: 'operator-1',
      sessionId: 'native-session-1',
    });
    expect(mocks.sourceDecision).toHaveBeenCalledExactlyOnceWith({
      id: queuedTaste.sourceRef,
      revision: queuedTaste.revision,
      decision: 'approve',
      decidedBy: 'operator-1',
      note: null,
    });
    expect(mocks.linearDecision).not.toHaveBeenCalled();
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      itemId: queuedTaste.id,
      decision: 'approve',
      holder: mocks.claim.mock.calls[0]?.[1],
      via: 'app',
      audit: {
        decidedBy: 'operator-1',
        content: null,
        note: null,
        traceparent: null,
      },
      sourceDecided: true,
    });
    expect(mocks.release).not.toHaveBeenCalled();
    expect(mocks.listOpen).not.toHaveBeenCalled();
    expect(mocks.refill).not.toHaveBeenCalled();
    const body = await response.json();
    expect(body).toMatchObject({
      decision: 'approve',
      duplicate: false,
      observation: {
        contract: APPROVAL_CONTRACT,
        workspace: 'ov',
        pendingCount: 1,
        items: [{ id: next.id, availableDecisions: ['approve', 'reject'] }],
      },
    });
    expect(body.observation.items[0]).not.toHaveProperty('payload');
  });

  it('replays the matching decision and rejects a conflicting decision without a second write', async () => {
    mocks.find.mockResolvedValue({
      ...queuedTaste,
      state: 'decided',
      decision: 'approve',
    });
    const replay = await decide();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      duplicate: true,
      decision: 'approve',
    });
    expect((await decide({ decision: 'reject' })).status).toBe(409);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
    expect(mocks.recordAction).not.toHaveBeenCalled();
    expect(mocks.refill).toHaveBeenCalledExactlyOnceWith({
      workspace: 'ov',
      recipientUserId: 'ov:founder',
    });
  });

  it('repairs a queue failure after a recorded source decision and carries the replay result', async () => {
    mocks.recordAction.mockRejectedValueOnce(new Error('queue unavailable'));
    const failure = await decide();
    expect(failure.status).toBe(503);
    expect(mocks.release).toHaveBeenCalledExactlyOnceWith(
      queuedTaste.id,
      mocks.claim.mock.calls[0]?.[1]
    );
    mocks.sourceDecision.mockResolvedValueOnce({
      outcome: 'recorded',
      duplicate: true,
    });
    const replay = await decide();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      duplicate: true,
      decision: 'approve',
    });
    expect(mocks.recordAction).toHaveBeenCalledTimes(2);
  });

  it('refuses a claim-verification card even if somebody classified it as low-risk taste', async () => {
    mocks.find.mockResolvedValue({
      ...queuedTaste,
      payload: { kind: 'taste', idempotencyKey: 'claim-verification_fixture' },
    });
    const response = await decide({ decision: 'reject', risk: 'low' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'decision_not_supported' });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
  });

  it('returns the recorded legacy decision when mobile loses the source race', async () => {
    const item = {
      ...approval,
      sourceRef: '79a98840-698f-4063-8cfe-1eb008166033',
      recipientUserId: 'operator-1',
      revision: queuedTaste.revision,
      risk: 'outbound',
    };
    mocks.find.mockResolvedValueOnce(item).mockResolvedValueOnce({
      ...item,
      state: 'decided',
      decision: 'approve',
      decidedVia: 'web',
    });
    const profileDecision = vi
      .spyOn(profileApprovalDecision, 'decideNativeProfileApproval')
      .mockResolvedValue({ ok: false, reason: 'not_pending' });

    const response = await decide({}, { workspace: 'customer' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      decision: 'approve',
      duplicate: true,
    });
    expect(profileDecision).toHaveBeenCalledExactlyOnceWith({
      approvalId: item.sourceRef,
      actorUserId: 'operator-1',
      decision: 'approve',
      revision: item.revision,
      audit: {
        decidedBy: 'operator-1',
        content: null,
        note: null,
        traceparent: null,
      },
    });
    expect(mocks.recordAction).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
    profileDecision.mockRestore();
  });

  it('leaves the Pen design candidate decision with its existing authority', async () => {
    mocks.find.mockResolvedValue({
      ...queuedTaste,
      payload: {
        kind: 'taste',
        idempotencyKey: 'design-loop_promotion_candidate',
      },
    });
    const response = await decide();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'decision_not_supported' });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
  });

  it.each(APPROVAL_RISKS.filter(isGuardedRisk))(
    'refuses a guarded %s approval with only a valid session',
    async risk => {
      mocks.find.mockResolvedValue({ ...queuedTaste, risk });

      const response = await decide();

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'decision_not_supported',
      });
      expect(mocks.claim).not.toHaveBeenCalled();
      expect(mocks.sourceDecision).not.toHaveBeenCalled();
    }
  );

  it.each([
    [404, { ...queuedTaste, recipientUserId: 'another-user' }],
    [404, { ...queuedTaste, workspace: 'customer' }],
    [409, { ...queuedTaste, revision: 'b'.repeat(32) }],
    [410, { ...queuedTaste, state: 'superseded' }],
  ])(
    'refuses status %s before claiming a card or calling the source',
    async (status, item) => {
      mocks.find.mockResolvedValue(item);
      expect((await decide()).status).toBe(status);
      expect(mocks.claim).not.toHaveBeenCalled();
      expect(mocks.sourceDecision).not.toHaveBeenCalled();
    }
  );

  it('rejects a browser-only request and a locked native session before reading an item', async () => {
    expect((await decide({}, { bearer: false })).status).toBe(401);
    mocks.assertPrivacyUnlocked.mockRejectedValueOnce(
      new OviePrivacyLockError(
        'PRIVACY_UNLOCK_REQUIRED',
        'Unlock Ovie to continue.'
      )
    );
    expect((await decide()).status).toBe(403);
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it('refuses to write when another caller holds the queue lease', async () => {
    mocks.claim.mockResolvedValue(null);
    expect((await decide()).status).toBe(409);
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it.each([
    ['unsupported', 403],
    ['closed', 410],
    ['conflict', 409],
  ])(
    'releases the lease when the current source reports %s',
    async (outcome, status) => {
      mocks.sourceDecision.mockResolvedValue({ outcome });
      expect((await decide()).status).toBe(status);
      expect(mocks.recordAction).not.toHaveBeenCalled();
      expect(mocks.release).toHaveBeenCalledExactlyOnceWith(
        queuedTaste.id,
        mocks.claim.mock.calls[0]?.[1]
      );
    }
  );

  it('releases the lease when the queue refuses to settle the recorded source outcome', async () => {
    mocks.recordAction.mockResolvedValue({
      outcome: 'conflict',
      item: queuedTaste,
      open: [],
    });
    expect((await decide()).status).toBe(409);
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('rejects malformed ID and push delivery for this app-only path before its lookup', async () => {
    expect((await decide({}, { id: 'plain-string' })).status).toBe(404);
    expect((await decide({ via: 'push' })).status).toBe(400);
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it('accepts MCP elicitation actions, echoes the verb and audits the trace', async () => {
    const trace = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
    const request = new NextRequest(
      `https://jov.ie/api/mobile/v1/approvals/${queuedTaste.id}/decision?workspace=ov`,
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer test-session',
          'content-type': 'application/json',
          traceparent: trace,
        },
        body: JSON.stringify({
          decision: 'decline',
          via: 'app',
          revision: queuedTaste.revision,
          note: 'Not this week',
        }),
      }
    );
    const response = await POST(request, {
      params: Promise.resolve({ id: queuedTaste.id }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      decision: 'decline',
      action: 'decline',
      duplicate: false,
    });
    expect(mocks.sourceDecision).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'reject' })
    );
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        decision: 'reject',
        audit: {
          decidedBy: 'operator-1',
          content: null,
          note: 'Not this week',
          traceparent: trace,
        },
      })
    );
  });

  it('writes a needs-Tim decline and its note back to Linear, then audits it', async () => {
    const ask: QueuedApproval = {
      ...queuedTaste,
      itemType: 'ov.linear.needs-tim',
      source: 'linear',
      sourceRef: 'linear-issue-1',
      payload: { identifier: 'JOV-1' },
    };
    mocks.find.mockResolvedValue(ask);
    mocks.claim.mockResolvedValue(ask);
    mocks.linearDecision.mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
    });
    const response = await decide({ decision: 'decline', note: 'Too early.' });
    expect(response.status).toBe(200);
    expect(mocks.linearDecision).toHaveBeenCalledExactlyOnceWith({
      id: 'linear-issue-1',
      revision: ask.revision,
      decision: 'reject',
      decidedBy: 'operator-1',
      note: 'Too early.',
    });
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        itemId: ask.id,
        decision: 'reject',
        audit: expect.objectContaining({ note: 'Too early.' }),
      })
    );
  });

  it('returns 410 without an audit line when the ask was answered in Linear', async () => {
    const ask: QueuedApproval = {
      ...queuedTaste,
      itemType: 'ov.linear.needs-tim',
      source: 'linear',
      sourceRef: 'linear-issue-1',
      payload: {},
    };
    mocks.find.mockResolvedValue(ask);
    mocks.claim.mockResolvedValue(ask);
    mocks.linearDecision.mockResolvedValue({ outcome: 'closed' });
    const response = await decide({ decision: 'accept' });
    expect(response.status).toBe(410);
    expect(mocks.recordAction).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('refuses cancel while no source can take it, without a write', async () => {
    const response = await decide({ decision: 'cancel' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'decision_not_supported' });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
  });

  it.each([
    ['content without a requested schema', { content: { caption: 'x' } }],
    ['a note on an accept', { decision: 'accept', note: 'why' }],
  ])('refuses %s before any write', async (_label, body) => {
    const response = await decide(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_content' });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
  });

  it('refuses an item whose stored type is not registered for its product', async () => {
    mocks.find.mockResolvedValue({
      ...queuedTaste,
      itemType: 'customer.profile-approval',
    });
    expect((await decide()).status).toBe(403);
    expect(mocks.sourceDecision).not.toHaveBeenCalled();
  });
});
