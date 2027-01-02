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
  recordSourceAction: vi.fn(),
}));

vi.mock('./queue.server', () => ({
  approvalQueue: { recordSourceAction: harness.recordSourceAction },
}));

vi.mock('@/lib/release-to-revenue/distribution-drafts', () => ({
  listDistributionDraftsForRun: async () =>
    harness.draft ? { items: [harness.draft] } : null,
  approveDistributionDraft: harness.approve,
  rejectDistributionDraft: harness.reject,
}));

const {
  closeInboxItemForReleasesPageDecision,
  decideReleaseDraftAtSource,
  refuseApprovalDraftedBeforeChecks,
} = await import('./release-draft-decision.server');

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

  it('refuses a stale social approval before dispatch', async () => {
    harness.draft = fixtureDraft({
      channel: 'social_post',
      platform: 'instagram',
    });
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'unsupported',
    });
    expect(harness.approve).not.toHaveBeenCalled();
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

  it.each(
    Object.values(HOLDS).filter(hold => hold.code !== 'send-unconfirmed')
  )('keeps the item open with the $code reason', async hold => {
    harness.approve.mockResolvedValue({ ok: false, code: 'held', hold });
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'held',
      reason: hold.reason,
    });
  });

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

  it.each(['approved', 'dispatched', 'failed', 'undeliverable'] as const)(
    'never re-sends a draft already %s',
    async status => {
      harness.draft = fixtureDraft({ status });
      await expect(decide('approve')).resolves.toEqual({
        outcome: 'recorded',
        duplicate: true,
      });
      expect(harness.approve).not.toHaveBeenCalled();
    }
  );

  it('refuses to reject a draft that was approved', async () => {
    harness.draft = fixtureDraft({ status: 'approved' });
    await expect(decide('reject')).resolves.toEqual({ outcome: 'conflict' });
    expect(harness.reject).not.toHaveBeenCalled();
  });

  it('sends once when a second approve lands while the first is sending', async () => {
    let finish: (value: { ok: true }) => void = () => undefined;
    harness.approve.mockImplementation(() => {
      harness.draft = fixtureDraft({ status: 'approved' });
      return new Promise(resolve => {
        finish = resolve;
      });
    });
    const first = decide('approve');
    await vi.waitFor(() => expect(harness.approve).toHaveBeenCalledTimes(1));
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'recorded',
      duplicate: true,
    });
    finish({ ok: true });
    await expect(first).resolves.toEqual({
      outcome: 'recorded',
      duplicate: false,
    });
    expect(harness.approve).toHaveBeenCalledTimes(1);
  });

  it('does not send again when the artist retries after a timed-out send', async () => {
    harness.approve.mockImplementation(async () => {
      harness.draft = fixtureDraft({ status: 'approved' });
      throw new Error('function timed out');
    });
    await expect(decide('approve')).rejects.toThrow('function timed out');
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'recorded',
      duplicate: true,
    });
    expect(harness.approve).toHaveBeenCalledTimes(1);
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

  it('refuses a releases-page approve of a draft written before the checks', async () => {
    const input = { runId: RUN, draftId: 'sms-1', userId: ARTIST };
    harness.draft = fixtureDraft({ createdAt: '2026-12-20T09:00:00.000Z' });
    await expect(refuseApprovalDraftedBeforeChecks(input)).resolves.toBe(
      'drafted-before-checks'
    );
    harness.draft = fixtureDraft();
    await expect(refuseApprovalDraftedBeforeChecks(input)).resolves.toBeNull();
  });

  it('closes the inbox item as decided after a releases-page answer', async () => {
    await closeInboxItemForReleasesPageDecision('reject')({
      runId: RUN,
      draftId: 'sms-1',
      userId: ARTIST,
    });
    expect(harness.recordSourceAction).toHaveBeenCalledWith({
      identity: { workspace: 'customer', recipientUserId: ARTIST },
      source: 'release-draft',
      sourceRef: `${RUN}:sms-1`,
      decision: 'reject',
      via: 'web',
    });
  });

  it('records the accept, never "nothing was sent", when the send result is unknown', async () => {
    harness.approve.mockResolvedValue({
      ok: false,
      code: 'held',
      hold: HOLDS['send-unconfirmed'],
    });
    await expect(decide('approve')).resolves.toEqual({
      outcome: 'recorded',
      duplicate: false,
    });
  });
});
