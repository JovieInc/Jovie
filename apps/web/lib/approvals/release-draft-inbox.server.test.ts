import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  refill: vi.fn(),
  listOpen: vi.fn(),
  listDrafts: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('./queue.server', () => ({
  approvalQueue: { refill: harness.refill, listOpen: harness.listOpen },
}));
vi.mock('@/lib/release-to-revenue/distribution-drafts', () => ({
  listDistributionDraftsForRun: harness.listDrafts,
}));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));

const { loadReleaseDraftInboxItems } = await import(
  './release-draft-inbox.server'
);

function openItem(draftId: string) {
  return {
    id: `item-${draftId}`,
    source: 'release-draft',
    revision: 'r'.repeat(32),
    title: 'Text your fans?',
    facts: [],
    payload: {
      runId: 'fixture-run',
      draftId,
      releaseTitle: 'Fixture Song',
      channel: 'sms',
      platform: 'sms',
      body: 'Out now',
      approxRecipients: 40,
      hold: null,
      editHref: '/app/releases',
    },
  };
}

describe('loadReleaseDraftInboxItems', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.listOpen.mockResolvedValue([
      openItem('sms-pending'),
      openItem('sms-sending'),
      openItem('sms-sent'),
      openItem('sms-stopped'),
    ]);
    harness.listDrafts.mockResolvedValue({
      items: [
        { id: 'sms-pending', status: 'pending' },
        { id: 'sms-sending', status: 'approved' },
        {
          id: 'sms-sent',
          status: 'dispatched',
          delivery: { acceptedRecipients: 40, attemptedRecipients: 40 },
        },
        {
          id: 'sms-stopped',
          status: 'failed',
          delivery: { acceptedRecipients: 3, attemptedRecipients: 40 },
        },
      ],
    });
  });

  it('shows an answered draft as its send, read once per run', async () => {
    const items = await loadReleaseDraftInboxItems('artist-1');
    expect(items.map(item => item.send)).toEqual([
      null,
      { kind: 'unconfirmed' },
      { kind: 'sent', sent: 40 },
      { kind: 'stopped', sent: 3, attempted: 40 },
    ]);
    expect(harness.listDrafts).toHaveBeenCalledTimes(1);
    expect(harness.listDrafts).toHaveBeenCalledWith({
      runId: 'fixture-run',
      userId: 'artist-1',
    });
  });

  it('still renders when the drafts cannot be read', async () => {
    harness.listDrafts.mockRejectedValue(new Error('db down'));
    await expect(loadReleaseDraftInboxItems('artist-1')).resolves.toEqual([]);
  });
});
