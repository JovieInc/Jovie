import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  resolvePrincipal: vi.fn(),
  decide: vi.fn(),
  getCard: vi.fn(),
  decideClaim: vi.fn(),
  captureError: vi.fn(),
  captureWarning: vi.fn(),
  requireOvieApiAccess: vi.fn(),
  recordInboxDecision: vi.fn(),
}));

vi.mock('@/lib/ovie/inbox.server', () => ({
  recordOvieInboxDecision: hoisted.recordInboxDecision,
}));

vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  requireOvieApiAccess: hoisted.requireOvieApiAccess,
}));

vi.mock('@/lib/ovie/mcp/principal', () => ({
  resolveOviePrincipal: hoisted.resolvePrincipal,
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  decideSummerCard: hoisted.decide,
  getSummerCard: hoisted.getCard,
}));
vi.mock('@/lib/claim/claim-verification-review.server', async () => {
  const prefix = 'claim-verification_';
  return {
    decideClaimVerification: hoisted.decideClaim,
    profileIdFromClaimCardKey: (key: string) =>
      key.startsWith(prefix) ? key.slice(prefix.length) : null,
  };
});
vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureError,
  captureWarning: hoisted.captureWarning,
}));

const { POST } = await import(
  '@/app/api/ovie/summer-cards/[id]/decision/route'
);

const CARD_ID = 'sc_0123456789abcdef0123456789abcdef';
const admin = {
  authenticated: true,
  isAdmin: true,
  subject: 'user-1',
  email: 'founder@jov.ie',
  scopes: ['ovie:read', 'ovie:write'],
};
const CLAIM_PROFILE = '11111111-2222-4333-8444-555555555555';

function call(
  body: unknown,
  id = CARD_ID,
  extraHeaders: Record<string, string> = {}
) {
  return POST(
    new Request(`https://jov.ie/api/ovie/summer-cards/${id}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...extraHeaders },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}

describe('POST /api/ovie/summer-cards/[id]/decision', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolvePrincipal.mockResolvedValue(admin);
    hoisted.requireOvieApiAccess.mockResolvedValue(null);
    hoisted.recordInboxDecision.mockResolvedValue(null);
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: 'summer-outbound-123',
      status: 'pending',
    });
  });

  it('never runs claim actions for ordinary Summer cards', async () => {
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID, status: 'approved' },
    });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(200);
    expect(hoisted.decideClaim).not.toHaveBeenCalled();
  });

  it('records the decision on the approval queue and returns the new Inbox', async () => {
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID, status: 'approved' },
    });
    const inbox = { cases: [], issues: [] };
    hoisted.recordInboxDecision.mockResolvedValue(inbox);
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      card: { id: CARD_ID, status: 'approved' },
      inbox,
    });
    expect(hoisted.recordInboxDecision).toHaveBeenCalledWith({
      cardId: CARD_ID,
      decision: 'approve',
      via: 'web',
    });
  });

  it('never touches the queue when the card was already decided', async () => {
    hoisted.decide.mockResolvedValue({
      outcome: 'already_decided',
      card: { id: CARD_ID, status: 'rejected' },
    });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(409);
    expect(hoisted.recordInboxDecision).not.toHaveBeenCalled();
  });

  it('applies a claim-verification decision before closing its card', async () => {
    const PROFILE = '11111111-2222-4333-8444-555555555555';
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: `claim-verification_${PROFILE}`,
      status: 'pending',
    });
    hoisted.decideClaim.mockResolvedValue({
      outcome: 'decided',
      record: { status: 'rejected' },
    });
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID, status: 'rejected' },
    });

    const response = await call({ decision: 'reject', comment: 'no proof' });

    expect(response.status).toBe(200);
    expect(hoisted.decideClaim).toHaveBeenCalledWith({
      profileId: PROFILE,
      decision: 'reject',
      reason: 'no proof',
      decidedBy: 'founder@jov.ie',
      fromCard: true,
    });
    expect(hoisted.decideClaim.mock.invocationCallOrder[0]).toBeLessThan(
      hoisted.decide.mock.invocationCallOrder[0]
    );
  });

  it('leaves the claim card pending when the claim decision cannot apply', async () => {
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: 'claim-verification_11111111-2222-4333-8444-555555555555',
      status: 'pending',
    });
    hoisted.decideClaim.mockResolvedValue({ outcome: 'identity_conflict' });

    const response = await call({ decision: 'approve' });

    expect(response.status).toBe(409);
    expect(hoisted.decide).not.toHaveBeenCalled();
    // A refused answer reaches someone who can fix why (JOV-18373).
    expect(hoisted.captureWarning).toHaveBeenCalledWith(
      'Claim decision refused',
      undefined,
      expect.objectContaining({
        decision: 'approve',
        outcome: 'identity_conflict',
      })
    );
  });

  it('returns 401 for an unauthenticated caller', async () => {
    hoisted.resolvePrincipal.mockResolvedValue({
      authenticated: false,
      isAdmin: false,
      scopes: [],
    });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(401);
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('returns 403 for a signed-in non-admin', async () => {
    hoisted.resolvePrincipal.mockResolvedValue({ ...admin, isAdmin: false });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(403);
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('returns 404 for a malformed id without querying', async () => {
    const response = await call({ decision: 'approve' }, 'not-a-uuid');
    expect(response.status).toBe(404);
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('rejects an unknown decision with 422', async () => {
    const response = await call({ decision: 'send' });
    expect(response.status).toBe(422);
  });

  it('records the decision and who made it', async () => {
    const card = { id: CARD_ID, status: 'approved', comment: 'ship it' };
    hoisted.decide.mockResolvedValue({ outcome: 'decided', card });
    const response = await call({ decision: 'approve', comment: 'ship it' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({ card });
    expect(hoisted.decide).toHaveBeenCalledWith({
      id: CARD_ID,
      decision: 'approve',
      comment: 'ship it',
      decidedBy: 'founder@jov.ie',
    });
  });

  it('keeps decisions final: a second decision is 409', async () => {
    const card = { id: CARD_ID, status: 'rejected' };
    hoisted.decide.mockResolvedValue({ outcome: 'already_decided', card });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: 'already_decided',
      card,
    });
  });

  it('returns 404 for an unknown card', async () => {
    hoisted.decide.mockResolvedValue({ outcome: 'not_found' });
    const response = await call({ decision: 'reject' });
    expect(response.status).toBe(404);
  });

  it('returns 403 for a principal without the ovie:write scope', async () => {
    // An `ovie:read` OAuth token must never record decisions, and above all
    // never approve a claim or refund a subscription.
    hoisted.resolvePrincipal.mockResolvedValue({
      ...admin,
      scopes: ['ovie:read'],
    });
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: `claim-verification_${CLAIM_PROFILE}`,
      status: 'pending',
    });
    const response = await call({ decision: 'reject' }, CARD_ID, {
      authorization: 'Bearer read-only-token',
    });
    expect(response.status).toBe(403);
    expect(hoisted.decideClaim).not.toHaveBeenCalled();
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('requires a fresh passkey step-up before a session decides a claim card', async () => {
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: `claim-verification_${CLAIM_PROFILE}`,
      status: 'pending',
    });
    hoisted.requireOvieApiAccess.mockResolvedValue(
      Response.json(
        { error: 'Verify your passkey.', code: 'PASSKEY_STEP_UP_REQUIRED' },
        { status: 403 }
      )
    );

    const response = await call({ decision: 'reject' });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      code: 'PASSKEY_STEP_UP_REQUIRED',
    });
    expect(hoisted.requireOvieApiAccess).toHaveBeenCalledWith({
      privileged: true,
    });
    expect(hoisted.decideClaim).not.toHaveBeenCalled();
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('does not ask for a step-up on ordinary Summer cards', async () => {
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID, status: 'approved' },
    });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(200);
    expect(hoisted.requireOvieApiAccess).not.toHaveBeenCalled();
  });

  it('lets a write-scoped bearer decide a claim card without a session step-up', async () => {
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: `claim-verification_${CLAIM_PROFILE}`,
      status: 'pending',
    });
    hoisted.decideClaim.mockResolvedValue({
      outcome: 'decided',
      record: { status: 'verified' },
    });
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID, status: 'approved' },
    });
    const response = await call({ decision: 'approve' }, CARD_ID, {
      authorization: 'Bearer lander-token',
    });
    expect(response.status).toBe(200);
    expect(hoisted.requireOvieApiAccess).not.toHaveBeenCalled();
    expect(hoisted.decideClaim).toHaveBeenCalled();
  });

  it('leaves the card pending while another decision holds the claim', async () => {
    hoisted.getCard.mockResolvedValue({
      id: CARD_ID,
      idempotencyKey: `claim-verification_${CLAIM_PROFILE}`,
      status: 'pending',
    });
    hoisted.decideClaim.mockResolvedValue({ outcome: 'in_progress' });
    const response = await call({ decision: 'approve' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: 'decision_in_progress',
    });
    expect(hoisted.decide).not.toHaveBeenCalled();
  });
});
