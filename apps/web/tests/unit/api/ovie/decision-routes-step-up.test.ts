/**
 * Every route an Ovie inbox decision posts to must say when only the passkey
 * is missing. A bare 403 leaves the operator with a button that never works.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxDecisionTarget } from '@/lib/ovie/inbox';
import { inboxDecisionRequest } from '@/lib/ovie/inbox-decision-request';

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  role: vi.fn(),
  mfa: vi.fn(),
  entitlements: vi.fn(),
  card: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/auth/cached', () => ({ getFreshAuth: m.auth }));
vi.mock('@/lib/admin/roles', () => ({ isAdmin: m.role }));
vi.mock('@/lib/admin/mfa', () => ({ hasRecentAdminMfaReverification: m.mfa }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: m.entitlements,
}));
vi.mock('@/lib/ovie/privacy-lock/server', async importOriginal => ({
  ...(await importOriginal<object>()),
  assertOviePrivacyUnlocked: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  getSummerCard: m.card,
  decideSummerCard: vi.fn(),
}));

import { POST as claimDecision } from '@/app/api/admin/claim-verifications/[profileId]/decision/route';
import { POST as moreProof } from '@/app/api/admin/claim-verifications/[profileId]/more-proof/route';
import { POST as designReview } from '@/app/api/admin/design-lab/proposals/[proposalId]/review/route';
import { POST as timActions } from '@/app/api/admin/hud/tim-actions/route';
import { POST as visualReview } from '@/app/api/admin/hud/visual-qa/[runId]/review/route';
import { POST as certificationDecision } from '@/app/api/ovie/certifications/decisions/route';
import { POST as summerDecision } from '@/app/api/ovie/summer-cards/[id]/decision/route';

const CARD = 'sc_0123456789abcdef0123456789abcdef';
const PROFILE = '11111111-1111-4111-8111-111111111111';

const ROUTES: Record<
  InboxDecisionTarget['kind'],
  {
    readonly target: InboxDecisionTarget;
    readonly post: (request: NextRequest) => Promise<Response>;
  }
> = {
  linear: {
    target: { kind: 'linear', id: 'made-up' },
    post: request => timActions(request),
  },
  visual: {
    target: { kind: 'visual', id: 'run', surfaceId: 'home' },
    post: request =>
      visualReview(request, { params: Promise.resolve({ runId: 'run' }) }),
  },
  design: {
    target: { kind: 'design', id: 'made-up', dayBucket: '2026-10-02' },
    post: request =>
      designReview(request, {
        params: Promise.resolve({ proposalId: 'made-up' }),
      }),
  },
  summer: {
    target: { kind: 'summer', id: CARD },
    post: request =>
      summerDecision(request, { params: Promise.resolve({ id: CARD }) }),
  },
  certification: {
    target: { kind: 'certification', id: 'made-up', evidenceDigest: 'd' },
    post: request => certificationDecision(request),
  },
};

function request(url: string, body: unknown = {}) {
  return new NextRequest(`https://jov.ie${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ userId: 'operator', sessionId: 'session' });
  m.role.mockResolvedValue(true);
  m.mfa.mockResolvedValue(false);
  m.entitlements.mockResolvedValue({
    isAuthenticated: true,
    isAdmin: false,
    userId: 'operator',
    email: 'operator@example.com',
  });
  // An artist claim is the Summer card that needs the passkey.
  m.card.mockResolvedValue({
    id: CARD,
    idempotencyKey: `claim-verification_${PROFILE}`,
    status: 'pending',
  });
});

describe('Ovie decision routes without a live passkey step-up', () => {
  it.each(Object.entries(ROUTES))('%s names the passkey', async (_, route) => {
    const decision = inboxDecisionRequest(
      route.target,
      'approve',
      '',
      'made-up-action'
    );
    const response = await route.post(request(decision.url, decision.body));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'PASSKEY_STEP_UP_REQUIRED',
    });
  });

  it.each([
    ['decision', claimDecision],
    ['more-proof', moreProof],
  ])('artist claim %s names the passkey', async (path, post) => {
    const response = await post(
      request(`/api/admin/claim-verifications/${PROFILE}/${path}`),
      { params: Promise.resolve({ profileId: PROFILE }) }
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'PASSKEY_STEP_UP_REQUIRED',
    });
  });

  it('never tells someone who is not an operator to verify a passkey', async () => {
    m.role.mockResolvedValue(false);
    for (const route of Object.values(ROUTES)) {
      const decision = inboxDecisionRequest(route.target, 'approve', '', 'a');
      const response = await route.post(request(decision.url, decision.body));
      expect(response.status).toBe(403);
      expect((await response.json()).code).not.toBe('PASSKEY_STEP_UP_REQUIRED');
    }
  });
});
