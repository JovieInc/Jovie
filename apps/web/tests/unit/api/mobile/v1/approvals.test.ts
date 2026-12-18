import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as GET_EVIDENCE } from '@/app/api/mobile/v1/approvals/[id]/evidence/route';
import { GET } from '@/app/api/mobile/v1/approvals/route';
import { APPROVAL_CONTRACT } from '@/lib/approvals/contract';
import type { QueuedApproval } from '@/lib/approvals/queue';
import { approvalQueue } from '@/lib/approvals/queue.server';
import { OviePrivacyLockError } from '@/lib/ovie/privacy-lock/server';
import {
  summerCardId,
  summerCardRevision,
} from '@/lib/ovie/summer-card-digest';
import type { SummerCard } from '@/lib/ovie/summer-cards';

const mocks = vi.hoisted(() => ({
  resolveProfile: vi.fn(),
  isAdmin: vi.fn(),
  authorizeFounder: vi.fn(),
  assertPrivacyUnlocked: vi.fn(),
  listOpen: vi.fn(),
  getSummerCard: vi.fn(),
  readDesignCandidateImage: vi.fn(),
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
  dbApprovalQueueStore: { listOpen: mocks.listOpen },
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  getSummerCard: mocks.getSummerCard,
}));
vi.mock('@/lib/ovie/design-candidates.server', () => ({
  readDesignCandidateImage: mocks.readDesignCandidateImage,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/ovie/privacy-lock/server', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/ovie/privacy-lock/server')>();
  return { ...actual, assertOviePrivacyUnlocked: mocks.assertPrivacyUnlocked };
});

function makeRequest(workspace?: string) {
  const url = new URL('https://jov.ie/api/mobile/v1/approvals');
  if (workspace !== undefined) url.searchParams.set('workspace', workspace);
  return new NextRequest(url, {
    headers: {
      Authorization: 'Bearer test-session',
      Cookie: 'unrelated=browser',
    },
  });
}

const approval: QueuedApproval = {
  contract: APPROVAL_CONTRACT,
  id: 'approval-1',
  recipientUserId: 'creator-1',
  workspace: 'customer',
  source: 'profile-approval',
  sourceRef: 'profile-approval-1',
  revision: 'revision-1',
  dedupeKey: 'dedupe-1',
  title: 'Review the profile artwork?',
  recommendation: 'Keep the current crop.',
  facts: ['The crop matches the approved version.'],
  risk: 'low',
  screenshotUrl: null,
  deepLink: '/app/inbox',
  decisionDefault: null,
  itemType: 'customer.profile-approval',
  actor: null,
  origin: null,
  requestedSchema: null,
  evidence: [],
  spend: null,
  expiresAt: null,
  traceparent: null,
  state: 'open',
  createdAt: '2026-12-06T00:00:00.000Z',
  decidedAt: null,
  decision: null,
  decidedVia: null,
  rank: 2,
  payload: { internal: 'not for the client' },
  claimedBy: 'internal-lease-owner',
  leaseExpiresAt: null,
};

describe('GET /api/mobile/v1/approvals', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.resolveProfile.mockResolvedValue({
      ok: true,
      context: { clerkUserId: 'creator-1', sessionId: 'native-session-1' },
    });
    mocks.isAdmin.mockResolvedValue(false);
    mocks.authorizeFounder.mockReturnValue('forbidden');
    mocks.listOpen.mockResolvedValue([]);
    vi.spyOn(approvalQueue, 'refill').mockResolvedValue({
      ran: true,
      opened: 0,
      closed: 0,
      issues: [],
      failedSources: [],
    });
  });

  it('reads the authenticated recipient and returns only public contract fields in queue order', async () => {
    const second = { ...approval, id: 'approval-2', rank: 3 };
    mocks.listOpen.mockResolvedValue([approval, second]);

    const request = makeRequest();
    const response = await GET(request);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const sessionRequest = mocks.resolveProfile.mock.calls[0]?.[0] as Request;
    expect(sessionRequest.url).toBe(request.url);
    expect(sessionRequest.headers.get('authorization')).toBe(
      'Bearer test-session'
    );
    expect(sessionRequest.headers.has('cookie')).toBe(false);
    expect(approvalQueue.refill).toHaveBeenCalledExactlyOnceWith(
      { workspace: 'customer', recipientUserId: 'creator-1' },
      { force: true }
    );
    expect(mocks.listOpen).toHaveBeenCalledExactlyOnceWith({
      workspace: 'customer',
      recipientUserId: 'creator-1',
    });
    expect(mocks.authorizeFounder).not.toHaveBeenCalled();
    expect(mocks.assertPrivacyUnlocked).not.toHaveBeenCalled();
    expect(body).toMatchObject({
      contract: APPROVAL_CONTRACT,
      workspace: 'customer',
      pendingCount: 2,
      items: [
        { id: 'approval-1', title: approval.title },
        { id: 'approval-2', title: approval.title },
      ],
    });
    for (const item of body.items) {
      expect(item).not.toHaveProperty('payload');
      expect(item).not.toHaveProperty('rank');
      expect(item).not.toHaveProperty('claimedBy');
      expect(item).not.toHaveProperty('leaseExpiresAt');
    }
  });
  it('refuses browser-only requests before resolving a mobile session', async () => {
    const request = new NextRequest('https://jov.ie/api/mobile/v1/approvals', {
      headers: { Cookie: 'unrelated=browser' },
    });
    expect((await GET(request)).status).toBe(401);
    expect(mocks.resolveProfile).not.toHaveBeenCalled();
    expect(mocks.listOpen).not.toHaveBeenCalled();
  });

  it('requires a session before workspace or queue lookup', async () => {
    mocks.resolveProfile.mockResolvedValue({
      ok: false,
      response: Response.json(
        { error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      ),
    });

    expect((await GET(makeRequest('ov'))).status).toBe(401);
    expect(mocks.isAdmin).not.toHaveBeenCalled();
    expect(mocks.listOpen).not.toHaveBeenCalled();
  });

  it('rejects invalid workspaces and non-admin access before reading the founder queue', async () => {
    expect((await GET(makeRequest('other'))).status).toBe(400);
    expect((await GET(makeRequest('ov'))).status).toBe(403);
    expect(mocks.authorizeFounder).not.toHaveBeenCalled();
    expect(mocks.listOpen).not.toHaveBeenCalled();
  });

  it('denies another admin access to the reserved founder partition', async () => {
    mocks.isAdmin.mockResolvedValue(true);

    expect((await GET(makeRequest('ov'))).status).toBe(403);
    expect(mocks.authorizeFounder).toHaveBeenCalledWith('creator-1');
    expect(mocks.listOpen).not.toHaveBeenCalled();
  });

  it('reads only the existing founder partition for its authorized operator', async () => {
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('authorized');

    const response = await GET(makeRequest('ov'));

    expect(response.status).toBe(200);
    expect(mocks.assertPrivacyUnlocked).toHaveBeenCalledExactlyOnceWith({
      userId: 'creator-1',
      sessionId: 'native-session-1',
    });
    expect(mocks.listOpen).toHaveBeenCalledExactlyOnceWith({
      workspace: 'ov',
      recipientUserId: 'ov:founder',
    });
    await expect(response.json()).resolves.toEqual({
      contract: APPROVAL_CONTRACT,
      workspace: 'ov',
      pendingCount: 0,
      items: [],
    });
  });

  it.each([
    [
      new OviePrivacyLockError(
        'PRIVACY_UNLOCK_REQUIRED',
        'Unlock Ovie to continue.'
      ),
      403,
      'PRIVACY_UNLOCK_REQUIRED',
    ],
    [new Error('privacy store unavailable'), 503, 'PRIVACY_UNAVAILABLE'],
  ])(
    'keeps the operator queue private when its bearer session cannot clear the lock',
    async (error, status, code) => {
      mocks.isAdmin.mockResolvedValue(true);
      mocks.authorizeFounder.mockReturnValue('authorized');
      mocks.assertPrivacyUnlocked.mockRejectedValue(error);

      const response = await GET(makeRequest('ov'));

      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toContain('no-store');
      await expect(response.json()).resolves.toMatchObject({ code });
      expect(mocks.assertPrivacyUnlocked).toHaveBeenCalledExactlyOnceWith({
        userId: 'creator-1',
        sessionId: 'native-session-1',
      });
      expect(mocks.listOpen).not.toHaveBeenCalled();
    }
  );

  it('keeps Pen candidates visible but exposes no native decision action', async () => {
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('authorized');
    mocks.listOpen.mockResolvedValue([
      {
        ...approval,
        workspace: 'ov',
        recipientUserId: 'ov:founder',
        source: 'summer',
        payload: {
          kind: 'taste',
          idempotencyKey: 'design-loop_promotion_candidate',
        },
      },
    ]);
    const response = await GET(makeRequest('ov'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      pendingCount: 1,
      items: [{ id: approval.id, availableDecisions: [] }],
    });
  });

  it('projects only validated founder image paths through the existing protected route', async () => {
    const buyerScreenshot = {
      screenId: 'web/home',
      screenName: 'Home',
      capturedAt: '2026-12-06T00:00:00.000Z',
      runId: 'run-1',
      surfaceId: 'home',
    };
    const summer = {
      ...approval,
      workspace: 'ov',
      source: 'summer',
      recipientUserId: 'ov:founder',
    };
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('authorized');
    mocks.listOpen.mockResolvedValue([
      { ...summer, payload: { buyerScreenshot } },
      {
        ...summer,
        id: 'bad',
        payload: { buyerScreenshot: { ...buyerScreenshot, runId: '../other' } },
      },
      { ...summer, id: 'no-source', payload: null },
      { ...summer, id: 'bad-source', payload: 'invalid' },
      {
        ...summer,
        id: 'other-producer',
        source: 'linear',
        payload: { buyerScreenshot },
      },
    ]);
    const payload = await (await GET(makeRequest('ov'))).json();
    expect(
      payload.items.map(
        (item: { protectedScreenshotPath: string | null }) =>
          item.protectedScreenshotPath
      )
    ).toEqual([
      '/api/admin/hud/visual-qa/run-1/home/after',
      null,
      null,
      null,
      null,
    ]);
    expect(payload.items[0]).not.toHaveProperty('payload');

    mocks.listOpen.mockResolvedValue([
      { ...summer, workspace: 'customer', payload: { buyerScreenshot } },
    ]);
    const customer = await (await GET(makeRequest('customer'))).json();
    expect(customer.items[0].protectedScreenshotPath).toBeNull();
  });

  it('distinguishes an unavailable founder configuration from an empty queue', async () => {
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('unconfigured');

    const response = await GET(makeRequest('ov'));

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.listOpen).not.toHaveBeenCalled();
  });

  it('returns an unavailable response when the queue read fails', async () => {
    mocks.listOpen.mockRejectedValue(new Error('database unavailable'));

    const response = await GET(makeRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'Approvals unavailable',
    });
    expect(mocks.captureError).toHaveBeenCalledOnce();
  });
});

describe('GET /api/mobile/v1/approvals/[id]/evidence', () => {
  const id = '6a08f69d-c445-4e8c-b7dd-f7c73ed2c863';
  const idempotencyKey = 'design-loop_promotion_candidate';
  const sourceRef = summerCardId(idempotencyKey);
  const frame = 'frame-0123456789abcdef';
  const ref = `https://jov.ie/api/ovie/design-candidates/promotion/candidate/${frame}`;
  const card = {
    id: sourceRef,
    idempotencyKey,
    kind: 'taste',
    product: 'jov',
    title: approval.title,
    body: 'Review the Pen frame.',
    recommendation: approval.recommendation,
    defaultIfSilent: null,
    recipient: null,
    amountUsd: null,
    evidence: [ref],
    status: 'pending',
    comment: null,
    createdAt: approval.createdAt,
    decidedAt: null,
    decideBy: '2026-12-08T00:00:00.000Z',
    defaultDecision: 'reject',
    resolution: null,
    feedback: [],
    feedbackAt: null,
  } satisfies SummerCard;
  const revision = summerCardRevision(card);
  const item: QueuedApproval = {
    ...approval,
    id,
    workspace: 'ov',
    recipientUserId: 'ov:founder',
    source: 'summer',
    sourceRef,
    revision,
    payload: card,
  };

  function read({
    workspace = 'ov',
    itemId = id,
    version = revision,
    bearer = true,
  } = {}) {
    return GET_EVIDENCE(
      new NextRequest(
        `https://jov.ie/api/mobile/v1/approvals/${itemId}/evidence?workspace=${workspace}&revision=${version}`,
        { headers: bearer ? { Authorization: 'Bearer test-session' } : {} }
      ),
      { params: Promise.resolve({ id: itemId }) }
    );
  }

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.resolveProfile.mockResolvedValue({
      ok: true,
      context: { clerkUserId: 'founder', sessionId: 'native-session-1' },
    });
    mocks.isAdmin.mockResolvedValue(true);
    mocks.authorizeFounder.mockReturnValue('authorized');
    mocks.listOpen.mockResolvedValue([item]);
    mocks.getSummerCard.mockResolvedValue(card);
  });

  it('projects a read-only card and streams only its synthetic private PNG without caching', async () => {
    const list = await GET(makeRequest('ov'));
    const body = await list.json();
    expect(body.items[0]).toMatchObject({
      id,
      revision,
      hasProtectedDesignFrame: true,
      protectedScreenshotPath: null,
      availableDecisions: [],
    });
    expect(JSON.stringify(body)).not.toContain(ref);
    expect(mocks.readDesignCandidateImage).not.toHaveBeenCalled();

    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=',
      'base64'
    );
    mocks.readDesignCandidateImage.mockResolvedValue({
      stream: new Blob([png]).stream(),
    });
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
    expect(mocks.listOpen).toHaveBeenLastCalledWith({
      workspace: 'ov',
      recipientUserId: 'ov:founder',
    });
    expect(mocks.readDesignCandidateImage).toHaveBeenCalledExactlyOnceWith(
      'promotion',
      'candidate',
      frame
    );
  });

  it('denies missing bearer, another admin, locked sessions and the customer workspace before a queue read', async () => {
    expect((await read({ bearer: false })).status).toBe(401);
    mocks.authorizeFounder.mockReturnValueOnce('forbidden');
    expect((await read()).status).toBe(403);
    mocks.assertPrivacyUnlocked.mockRejectedValueOnce(
      new OviePrivacyLockError('PRIVACY_UNLOCK_REQUIRED', 'Unlock Ovie.')
    );
    expect((await read()).status).toBe(403);
    expect((await read({ workspace: 'customer' })).status).toBe(404);
    expect(mocks.listOpen).not.toHaveBeenCalled();
    expect(mocks.readDesignCandidateImage).not.toHaveBeenCalled();
  });

  it('denies mismatched items, recipient, workspace, closed state and stale revisions', async () => {
    expect(
      (await read({ itemId: '7a08f69d-c445-4e8c-b7dd-f7c73ed2c863' })).status
    ).toBe(404);
    expect((await read({ version: '0'.repeat(32) })).status).toBe(404);
    for (const outOfScope of [
      { ...item, recipientUserId: 'another-recipient' },
      { ...item, workspace: 'customer' },
      { ...item, state: 'superseded' },
    ]) {
      mocks.listOpen.mockResolvedValueOnce([outOfScope]);
      expect((await read()).status).toBe(404);
    }
    mocks.getSummerCard.mockResolvedValueOnce({ ...card, status: 'approved' });
    expect((await read()).status).toBe(404);
    expect(mocks.readDesignCandidateImage).not.toHaveBeenCalled();
  });

  it.each([
    ref.replace('jov.ie', 'example.test'),
    ref.replace('/candidate/', '/held-out/'),
    ref.replace('/frame-', '/render-'),
    `${ref}?token=held-out`,
  ])(
    'denies a held-out evidence ref (%s) without reading Blob',
    async heldOut => {
      const payload = { ...card, evidence: [heldOut] };
      const version = summerCardRevision(payload);
      mocks.listOpen.mockResolvedValue([
        { ...item, revision: version, payload },
      ]);
      mocks.getSummerCard.mockResolvedValue(payload);
      expect((await read({ version })).status).toBe(404);
      expect(mocks.readDesignCandidateImage).not.toHaveBeenCalled();
    }
  );

  it('denies a queued frame ref that is absent from the current source', async () => {
    const unrelatedRef = ref.replace(frame, 'frame-fedcba9876543210');
    mocks.listOpen.mockResolvedValue([
      { ...item, payload: { ...card, evidence: [unrelatedRef] } },
    ]);
    expect((await read()).status).toBe(404);
    expect(mocks.readDesignCandidateImage).not.toHaveBeenCalled();
  });
});
