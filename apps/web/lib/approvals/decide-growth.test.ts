import { beforeEach, describe, expect, it, vi } from 'vitest';
import { profileApprovalFixture } from './__tests__/queue.test-utils';
import type { GrowthSourceDecider } from './decide.server';
import type { QueuedApproval } from './queue';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  recordAction: vi.fn(),
  refill: vi.fn(),
  listOpen: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('./queue-store.server', () => ({
  dbApprovalQueueStore: { get: mocks.get },
}));
vi.mock('./queue.server', () => ({
  approvalQueue: {
    claim: mocks.claim,
    release: mocks.release,
    recordAction: mocks.recordAction,
    refill: mocks.refill,
    listOpen: mocks.listOpen,
  },
}));
vi.mock('./profile-approval-decision.server', () => ({
  decideNativeProfileApproval: vi.fn(),
}));

const { decideApproval } = await import('./decide.server');
const { isNativeDecisionSupported } = await import('@/lib/mobile/approvals');

const growthIdea: QueuedApproval = {
  ...profileApprovalFixture,
  id: '38b825bb-9371-4ca8-b9aa-5da61c54f2e3',
  workspace: 'ov',
  recipientUserId: 'ov:founder',
  itemType: 'ov.growth.idea',
  source: 'growth',
  sourceRef: '9f3c2a14-7b1e-4c55-9a0d-2e6b8f1c4d77',
  revision: 'a'.repeat(32),
  risk: 'low',
  payload: {},
  claimedBy: null,
};

function decide(
  verb: 'accept' | 'decline',
  note: string | null,
  growth: GrowthSourceDecider
) {
  return decideApproval(
    {
      itemId: growthIdea.id,
      scope: { workspace: 'ov', recipientUserId: 'ov:founder' },
      actorUserId: 'operator-1',
      verb,
      revision: growthIdea.revision,
      via: 'app',
      content: null,
      note,
      traceparent: null,
    },
    {
      isSupported: () => true,
      decideSummerCard: vi.fn(),
      decideGrowthIdea: growth,
    }
  );
}

describe('decideApproval for growth ideas', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.get.mockResolvedValue(growthIdea);
    mocks.claim.mockResolvedValue(growthIdea);
    mocks.listOpen.mockResolvedValue([]);
    mocks.recordAction.mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
      open: [],
    });
  });

  it('sends a decline and its reason to the growth source, then mirrors it on the queue', async () => {
    const growth = vi.fn<GrowthSourceDecider>().mockResolvedValue({
      outcome: 'recorded',
      duplicate: false,
    });
    const result = await decide('decline', 'Not our audience.', growth);
    expect(result).toMatchObject({ ok: true, decision: 'reject' });
    expect(growth).toHaveBeenCalledExactlyOnceWith({
      id: growthIdea.sourceRef,
      revision: growthIdea.revision,
      decision: 'reject',
      note: 'Not our audience.',
    });
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: growthIdea.id,
        decision: 'reject',
        sourceDecided: true,
      })
    );
  });

  it('keeps the item open and releases the lease when the growth source refuses', async () => {
    const growth = vi
      .fn<GrowthSourceDecider>()
      .mockResolvedValue({ outcome: 'conflict' });
    const result = await decide('accept', null, growth);
    expect(result).toMatchObject({ ok: false, error: 'decision_conflict' });
    expect(mocks.recordAction).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('lets the native Ov inbox answer a low-risk growth idea only', () => {
    expect(isNativeDecisionSupported(growthIdea)).toBe(true);
    expect(isNativeDecisionSupported({ ...growthIdea, risk: 'outbound' })).toBe(
      false
    );
    expect(
      isNativeDecisionSupported({ ...growthIdea, sourceRef: 'not-a-uuid' })
    ).toBe(false);
  });
});
