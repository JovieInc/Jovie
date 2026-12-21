import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  refill: vi.fn(),
  captureError: vi.fn(),
  listLinearIssues: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/approvals/queue.server', () => ({
  approvalQueue: { refill: hoisted.refill },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: hoisted.captureError }));
vi.mock('./mcp/founder-work', () => ({
  createLiveFounderWorkReader: () => ({
    listLinearIssues: hoisted.listLinearIssues,
  }),
}));
vi.mock('./summer-cards.server', () => ({ listSummerCards: vi.fn() }));

const { syncNeedsTimInbox } = await import('./linear-needs-tim.server');
const { FOUNDER_APPROVAL_PRODUCERS, linearNeedsTimProducer } = await import(
  './founder-approval-producers.server'
);

const NOW = new Date('2026-12-19T01:00:00.000Z');
const FOUNDER = { workspace: 'ov', recipientUserId: 'ov:founder' } as const;
const labelled = {
  type: 'Issue',
  data: { team: { key: 'JOV' }, labels: [{ name: 'needs-tim' }] },
};

describe('syncNeedsTimInbox', () => {
  beforeEach(() => vi.resetAllMocks());

  it('refills the founder queue when a needs-Tim issue changes', async () => {
    hoisted.refill.mockResolvedValue({ ran: true });
    await syncNeedsTimInbox(labelled);
    expect(hoisted.refill).toHaveBeenCalledWith(FOUNDER, { force: true });
  });

  it('leaves the queue alone for unrelated issue events', async () => {
    await syncNeedsTimInbox({ type: 'Issue', data: { labels: [] } });
    expect(hoisted.refill).not.toHaveBeenCalled();
  });

  it('reports a failed push and leaves the read-time refill as backstop', async () => {
    hoisted.refill.mockRejectedValue(new Error('queue down'));
    await expect(syncNeedsTimInbox(labelled)).resolves.toBeUndefined();
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Linear needs-Tim inbox sync failed',
      expect.any(Error),
      { route: '/api/webhooks/linear' }
    );
  });
});

describe('linearNeedsTimProducer', () => {
  beforeEach(() => vi.resetAllMocks());

  it('is a founder producer', () => {
    expect(FOUNDER_APPROVAL_PRODUCERS).toContain(linearNeedsTimProducer);
    expect(linearNeedsTimProducer).toMatchObject({
      source: 'linear',
      workspace: 'ov',
    });
  });

  it('reads active labelled JOV issues and skips incomplete rows', async () => {
    hoisted.listLinearIssues.mockResolvedValue([
      {
        id: 'issue-1',
        identifier: 'JOV-1',
        title: 'Pick the launch price',
        url: 'https://linear.app/jovie/issue/JOV-1',
        priority: 2,
        priorityLabel: 'High',
        state: { name: 'Todo', type: 'unstarted' },
        assignee: null,
        createdAt: '2026-12-18T09:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
      {
        id: 'issue-2',
        identifier: null,
        title: 'Broken row',
        url: null,
        priority: null,
        priorityLabel: null,
        state: { name: null, type: null },
        assignee: null,
        createdAt: null,
        updatedAt: null,
      },
    ]);
    const asks = await linearNeedsTimProducer.produce({
      identity: FOUNDER,
      now: NOW,
    });
    expect(hoisted.listLinearIssues).toHaveBeenCalledWith(
      50,
      true,
      'needs-tim'
    );
    expect(asks.map(ask => ask.sourceRef)).toEqual(['issue-1']);
    expect(asks[0]).toMatchObject({
      itemType: 'ov.linear.needs-tim',
      payload: { identifier: 'JOV-1', state: { name: 'Todo' } },
    });
  });

  it('reports and rethrows an unreadable source so the queue marks it unavailable', async () => {
    const dead = new Error(
      'Linear label "needs-tim" does not exist on the JOV team, so no JOV issue can carry it'
    );
    hoisted.listLinearIssues.mockRejectedValue(dead);
    await expect(
      linearNeedsTimProducer.produce({ identity: FOUNDER, now: NOW })
    ).rejects.toBe(dead);
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Ovie needs-tim Linear source unreadable',
      dead,
      { route: 'ovie/founder-approval-producers', label: 'needs-tim' }
    );
  });
});
