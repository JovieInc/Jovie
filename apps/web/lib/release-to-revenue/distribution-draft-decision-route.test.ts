import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAuth } = vi.hoisted(() => ({ mockRequireAuth: vi.fn() }));

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: mockRequireAuth }));

import { handleDistributionDraftDecision } from './distribution-draft-decision-route';
import type { DecideDistributionDraftResult } from './distribution-drafts';

function decideWith(result: DecideDistributionDraftResult) {
  return handleDistributionDraftDecision({
    runId: 'run-1',
    draftId: 'draft-1',
    decide: async () => result,
    route: '/approve',
    actionLabel: 'approve',
  });
}

describe('handleDistributionDraftDecision', () => {
  beforeEach(() => {
    mockRequireAuth.mockResolvedValue({ userId: 'user-1', error: null });
  });

  it('answers a held approval with the reason and the waiting draft', async () => {
    const hold = {
      code: 'link-broken',
      reason: 'https://jov.ie/tim/merch does not open a working page.',
      checkedAt: '2026-06-22T12:00:00.000Z',
    } as const;
    const draft = {
      id: 'draft-1',
      channel: 'sms',
      platform: 'sms',
      variant: 'sms_blast',
      body: 'Listen: https://jov.ie/tim/merch',
      status: 'pending',
      createdAt: '2026-06-20T08:00:00.000Z',
      hold,
    } as const;

    const response = await decideWith({
      ok: false,
      code: 'held',
      hold,
      draft,
      runStatus: 'waiting_for_approval',
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'held',
      reason: hold.reason,
      draft,
      runStatus: 'waiting_for_approval',
    });
  });

  it('answers a second decision without a reason', async () => {
    const response = await decideWith({ ok: false, code: 'already-decided' });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'already-decided' });
  });
});
