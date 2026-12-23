// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseDistributionDraft } from '@/lib/release-to-revenue/types';
import {
  ARTIST,
  fixtureDraft,
  HOLDS,
  RUN,
} from './__tests__/release-draft.fixtures';

const harness = vi.hoisted(() => ({
  draft: null as ReleaseDistributionDraft | null,
  approve: vi.fn(),
  reject: vi.fn(),
}));

vi.mock('@/lib/release-to-revenue/distribution-drafts', () => ({
  listDistributionDraftsForRun: async () =>
    harness.draft ? { items: [harness.draft] } : null,
  approveDistributionDraft: harness.approve,
  rejectDistributionDraft: harness.reject,
}));

const { decideReleaseDraftAtSource } = await import(
  './release-draft-decision.server'
);

function decide(decision: 'approve' | 'reject') {
  return decideReleaseDraftAtSource({
    id: `${RUN}:sms-1`,
    revision: 'r',
    decision,
    decidedBy: ARTIST,
    note: null,
  });
}

describe('release draft decision', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.draft = fixtureDraft();
  });

  it('approves through the draft decide path as the artist', async () => {
    harness.approve.mockResolvedValue({ ok: true });
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'recorded',
      duplicate: false,
    });
    expect(harness.approve).toHaveBeenCalledWith({
      runId: RUN,
      draftId: 'sms-1',
      userId: ARTIST,
    });
  });

  it.each(Object.values(HOLDS))(
    'keeps the item open with the $code reason',
    async hold => {
      harness.approve.mockResolvedValue({ ok: false, code: 'held', hold });
      await expect(decide('approve')).resolves.toEqual({
        outcome: 'held',
        reason: hold.reason,
      });
    }
  );

  it('treats a repeat answer as a duplicate after already-decided', async () => {
    harness.reject.mockResolvedValue({ ok: false, code: 'already-decided' });
    harness.draft = fixtureDraft({ status: 'rejected' });
    await expect(decide('reject')).resolves.toEqual({
      outcome: 'recorded',
      duplicate: true,
    });
  });

  it('reports a conflict when the draft was answered the other way', async () => {
    harness.approve.mockResolvedValue({ ok: false, code: 'already-decided' });
    harness.draft = fixtureDraft();
    harness.approve.mockImplementation(async () => {
      harness.draft = fixtureDraft({ status: 'rejected' });
      return { ok: false, code: 'already-decided' };
    });
    await expect(decide('approve')).resolves.toEqual({ outcome: 'conflict' });
  });

  it('never approves a draft written before the checks', async () => {
    harness.draft = fixtureDraft({ createdAt: '2026-12-20T09:00:00.000Z' });
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'unsupported',
    });
    expect(harness.approve).not.toHaveBeenCalled();
  });

  it('closes on a malformed ref or missing draft', async () => {
    await expect(
      decideReleaseDraftAtSource({
        id: 'bad',
        revision: 'r',
        decision: 'reject',
        decidedBy: ARTIST,
        note: null,
      })
    ).resolves.toEqual({ outcome: 'closed' });
    harness.draft = null;
    await expect(decide('approve')).resolves.toEqual({ outcome: 'closed' });
  });
});
