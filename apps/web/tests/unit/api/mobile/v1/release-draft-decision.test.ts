import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/mobile/v1/approvals/[id]/decision/route';
import { profileApprovalFixture } from '@/lib/approvals/__tests__/queue.test-utils';
import {
  fixtureDraft,
  HOLDS,
  NOW,
  RUN,
  SOCIAL_DRAFT,
} from '@/lib/approvals/__tests__/release-draft.fixtures';
import type { QueuedApproval } from '@/lib/approvals/queue';
import { projectReleaseDraft } from '@/lib/approvals/release-draft';
import { releaseDraftPayloadSchema } from '@/lib/approvals/release-draft-item';
import {
  isNativeDecisionSupported,
  mobileApprovalEnvelope,
} from '@/lib/mobile/approvals';

const mocks = vi.hoisted(() => ({
  resolveProfile: vi.fn(),
  isAdmin: vi.fn(),
  listOpen: vi.fn(),
  find: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  recordAction: vi.fn(),
  refill: vi.fn(),
  sourceDecision: vi.fn(),
  linearDecision: vi.fn(),
  draftDecision: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/approvals/release-draft-decision.server', () => ({
  decideReleaseDraftAtSource: mocks.draftDecision,
}));
vi.mock('@/lib/mobile/ready-profile-route', () => ({
  resolveMobileReadyProfile: mocks.resolveProfile,
}));
vi.mock('@/lib/admin/roles', () => ({ isAdmin: mocks.isAdmin }));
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
const approval: QueuedApproval = profileApprovalFixture;

const draftID = '38b825bb-9371-4ca8-b9aa-5da61c54f2e3';

function decide(
  body: Record<string, unknown> = {},
  options: {
    workspace?: string;
    bearer?: boolean;
    id?: string;
  } = {}
) {
  const id = options.id ?? draftID;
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
        revision: 'a'.repeat(32),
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
    mocks.isAdmin.mockResolvedValue(false);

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

  describe('customer release drafts', () => {
    const scope = {
      workspace: 'customer',
      recipientUserId: 'operator-1',
    } as const;
    function queued(draft = fixtureDraft()): QueuedApproval {
      const item = projectReleaseDraft({
        runId: RUN,
        releaseTitle: 'Cinder Fog',
        draft,
        approxRecipients: 42,
        now: NOW,
        precheckHold: null,
      });
      return {
        ...approval,
        ...item,
        ...scope,
        id: draftID,
        claimedBy: null,
        source: 'release-draft',
        itemType: 'customer.release-draft',
        requestedSchema: item.requestedSchema ?? null,
      };
    }
    const text = queued();
    const confirmed = {
      decision: 'accept',
      content: { confirm: 'send' },
      revision: text.revision,
    };
    beforeEach(() => {
      mocks.find.mockResolvedValue(text);
      mocks.claim.mockResolvedValue(text);
      mocks.draftDecision.mockResolvedValue({
        outcome: 'recorded',
        duplicate: false,
      });
    });

    it('refuses to queue a manual post or approve stale no-effect cards', () => {
      expect(() => queued(SOCIAL_DRAFT)).toThrow('reachable text audience');
      for (const fields of [
        {
          channel: SOCIAL_DRAFT.channel,
          platform: SOCIAL_DRAFT.platform,
          approxRecipients: null,
        },
        { approxRecipients: 0 },
        { approxRecipients: null },
      ]) {
        const item = {
          ...text,
          payload: {
            ...releaseDraftPayloadSchema.parse(text.payload),
            ...fields,
          },
        };
        expect(isNativeDecisionSupported(item, 'approve')).toBe(false);
        expect(
          mobileApprovalEnvelope(scope, [item]).items[0]?.availableDecisions
        ).not.toContain('approve');
      }
    });

    it('keeps a reachable text outbound and lists button decisions', () => {
      const item = text;
      expect(isNativeDecisionSupported(item)).toBe(true);
      const [card] = mobileApprovalEnvelope(scope, [item]).items;
      expect(card).toMatchObject({
        risk: 'outbound',
        availableDecisions: ['approve', 'reject'],
        availableActions: ['accept', 'decline'],
        requestedSchema: item.requestedSchema,
      });
      expect(card).not.toHaveProperty('payload');
    });

    it('keeps retries behind confirmation and refuses unsafe projections', async () => {
      const retry = queued(fixtureDraft({ hold: HOLDS['link-broken'] }));
      expect(
        mobileApprovalEnvelope(scope, [
          retry,
          { ...text, risk: 'low' },
          { ...text, payload: null },
          { ...text, requestedSchema: null },
          { ...text, workspace: 'ov' },
        ]).items.map(item => item.availableDecisions)
      ).toEqual([['approve', 'reject'], [], [], ['reject'], []]);
      mocks.find.mockResolvedValue(retry);
      expect(
        (
          await decide(
            { revision: retry.revision, content: { confirm: 'yes' } },
            scope
          )
        ).status
      ).toBe(400);
      expect(mocks.draftDecision).not.toHaveBeenCalled();
    });

    it('rejects a text without confirming a send', async () => {
      expect(
        (await decide({ revision: text.revision, decision: 'reject' }, scope))
          .status
      ).toBe(200);
      expect(mocks.draftDecision).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ decision: 'reject', id: text.sourceRef })
      );
    });

    it('limits old drafts to reject and unconfirmed sends to no decision', async () => {
      const old = queued(fixtureDraft({ createdAt: '2025-01-01T00:00:00Z' }));
      const unknown = queued(
        fixtureDraft({ hold: HOLDS['send-unconfirmed'], status: 'approved' })
      );
      expect(mobileApprovalEnvelope(scope, [old, unknown]).items).toMatchObject(
        [
          { availableDecisions: ['reject'], availableActions: ['decline'] },
          { availableDecisions: [], availableActions: [] },
        ]
      );
      for (const item of [old, unknown]) {
        mocks.find.mockResolvedValue(item);
        expect((await decide({ revision: item.revision }, scope)).status).toBe(
          403
        );
      }
      expect(mocks.draftDecision).not.toHaveBeenCalled();
    });

    it.each(['accept', 'approve'])(
      'rejects %s without the explicit confirmation',
      async decision => {
        expect(
          (await decide({ decision, revision: text.revision }, scope)).status
        ).toBe(400);
        expect(mocks.claim).not.toHaveBeenCalled();
        expect(mocks.draftDecision).not.toHaveBeenCalled();
      }
    );

    it('fences other recipients, workspaces and revisions before dispatch', async () => {
      expect((await decide(confirmed)).status).toBe(403);
      mocks.find.mockResolvedValueOnce({ ...text, workspace: 'ov' });
      expect((await decide(confirmed, scope)).status).toBe(404);
      expect(
        (await decide({ ...confirmed, revision: 'b'.repeat(32) }, scope)).status
      ).toBe(409);
      mocks.find.mockResolvedValue({
        ...text,
        recipientUserId: 'another-artist',
      });
      expect((await decide(confirmed, scope)).status).toBe(404);
      expect(mocks.draftDecision).not.toHaveBeenCalled();
    });

    it('returns the source hold reason without recording an answer', async () => {
      const reason = HOLDS['link-broken'].reason;
      mocks.draftDecision.mockResolvedValue({ outcome: 'held', reason });
      const response = await decide(confirmed, scope);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'approval_held', reason });
      expect(mocks.recordAction).not.toHaveBeenCalled();
    });

    it('records a confirmed text once and replays the same answer', async () => {
      expect((await decide(confirmed, scope)).status).toBe(200);
      mocks.find.mockResolvedValue({
        ...text,
        state: 'decided',
        decision: 'approve',
      });
      const replay = await decide(confirmed, scope);
      expect(await replay.json()).toMatchObject({
        decision: 'accept',
        action: 'accept',
        duplicate: true,
      });
      expect(mocks.draftDecision).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          id: text.sourceRef,
          decidedBy: scope.recipientUserId,
          decision: 'approve',
        })
      );
      expect(mocks.recordAction).toHaveBeenCalledTimes(1);
    });
  });
});
