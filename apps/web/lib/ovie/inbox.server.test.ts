import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryApprovalQueueStore,
} from '@/lib/approvals/__tests__/queue.test-utils';
import { createApprovalQueue } from '@/lib/approvals/queue';
import { projectSummerInbox } from './inbox';
import {
  readOvieInbox,
  recordOvieInboxDecision,
  refillOvieQueueBackstop,
} from './inbox.server';
import {
  SUMMER_UNAVAILABLE_ISSUE,
  summerCardApproval,
} from './summer-approval-producer';
import type { SummerCard } from './summer-cards';

const mocks = vi.hoisted(() => ({
  cards: vi.fn(),
  captureError: vi.fn(),
  queue: { current: null as unknown },
}));
vi.mock('@/lib/ovie/summer-cards.server', () => ({
  listSummerCards: mocks.cards,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: mocks.captureError,
}));
// The real queue core over an in-memory store; Summer is its only producer.
vi.mock('@/lib/approvals/queue.server', () => ({
  get approvalQueue() {
    return mocks.queue.current;
  },
}));
// Any other source being imported would fail loudly here.
vi.mock('@/lib/agent-os/design-lab/proposals', () => {
  throw new Error('design proposals are not an Inbox source');
});
vi.mock('@/lib/hud/linear-actions', () => {
  throw new Error('Linear is not an Inbox source');
});

const card = (id: string, over: Partial<SummerCard> = {}): SummerCard => ({
  id,
  idempotencyKey: `key-${id}`,
  kind: 'spend',
  product: 'company',
  title: `Card ${id}`,
  body: 'Body',
  recommendation: 'Do it',
  defaultIfSilent: 'Do not spend',
  recipient: null,
  amountUsd: null,
  evidence: [],
  status: 'pending',
  comment: null,
  createdAt: '2026-10-02T00:00:00.000Z',
  decidedAt: null,
  decideBy: '2026-10-22T12:00:00.000Z',
  defaultDecision: 'reject',
  resolution: null,
  feedback: [],
  feedbackAt: null,
  ...over,
});

let memory: ReturnType<typeof createMemoryApprovalQueueStore>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cards.mockResolvedValue([]);
  memory = createMemoryApprovalQueueStore();
  let ids = 0;
  mocks.queue.current = createApprovalQueue({
    store: memory.store,
    producers: [
      {
        source: 'summer',
        workspace: 'ov',
        unavailableIssue: SUMMER_UNAVAILABLE_ISSUE,
        async produce() {
          const cards: SummerCard[] = await mocks.cards({ status: 'pending' });
          return cards.map(summerCardApproval);
        },
      },
    ],
    clock: () => new Date('2026-10-10T00:00:00.000Z'),
    newId: () => {
      ids += 1;
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
    },
  });
});

describe('Inbox is Summer-only, served from the approval queue', () => {
  it('asks only for pending Summer cards and returns them in Summer order', async () => {
    mocks.cards.mockResolvedValue([
      card('late', { decideBy: '2026-10-25T00:00:00.000Z' }),
      card('none', { decideBy: null as unknown as string }),
      card('early', { decideBy: '2026-10-20T00:00:00.000Z' }),
      card('tie-new', { createdAt: '2026-10-03T00:00:00.000Z' }),
      card('tie-old', { createdAt: '2026-10-01T00:00:00.000Z' }),
    ]);
    const result = await readOvieInbox();
    expect(mocks.cards).toHaveBeenCalledWith({ status: 'pending' });
    expect(result.cases.map(item => item.id)).toEqual([
      'summer-card:early',
      'summer-card:tie-old',
      'summer-card:tie-new',
      'summer-card:late',
      'summer-card:none',
    ]);
    expect(result.cases.every(item => item.source.system === 'summer')).toBe(
      true
    );
    expect(memory.eventsOfType('approval.item.opened')).toHaveLength(5);
  });

  it('renders each card exactly as the direct Summer projection does', async () => {
    const cards = [
      card('a', { kind: 'outbound', recipient: 'press@example.com' }),
      card('b', { defaultDecision: 'none', amountUsd: 12 }),
    ];
    mocks.cards.mockResolvedValue(cards);
    const result = await readOvieInbox();
    const direct = projectSummerInbox(cards);
    expect(result.cases.map(item => item.id).sort()).toEqual(
      direct.cases.map(item => item.id).sort()
    );
    for (const item of result.cases) {
      const expected = direct.cases.find(entry => entry.id === item.id);
      expect({ ...item, escalation: null }).toEqual({
        ...expected,
        escalation: null,
      });
    }
  });

  it('keeps pending cases beyond the former 100-case limit', async () => {
    mocks.cards.mockResolvedValue(
      Array.from({ length: 101 }, (_, i) => card(`c${i}`))
    );
    const result = await readOvieInbox();
    expect(result.cases).toHaveLength(101);
    expect(result.issues).toEqual([]);
  });

  it('reports a failed source without leaking the error', async () => {
    mocks.cards.mockRejectedValue(new Error('private connection detail'));
    const result = await readOvieInbox();
    expect(result.cases).toEqual([]);
    expect(result.issues).toEqual([SUMMER_UNAVAILABLE_ISSUE]);
    expect(JSON.stringify(result)).not.toContain('private connection detail');
  });

  it('keeps the queued cards when Summer is briefly unreadable', async () => {
    mocks.cards.mockResolvedValue([card('kept')]);
    await readOvieInbox();
    mocks.cards.mockRejectedValue(new Error('down'));
    const result = await readOvieInbox();
    expect(result.cases.map(item => item.id)).toEqual(['summer-card:kept']);
    expect(result.issues).toEqual([SUMMER_UNAVAILABLE_ISSUE]);
  });

  it('degrades to a direct Summer read when the queue is unreachable', async () => {
    mocks.cards.mockResolvedValue([card('direct')]);
    mocks.queue.current = {
      refill: vi.fn().mockRejectedValue(new Error('relation missing')),
      listOpen: vi.fn(),
    };
    const result = await readOvieInbox();
    expect(result.cases.map(item => item.id)).toEqual(['summer-card:direct']);
    expect(mocks.captureError).toHaveBeenCalledTimes(1);
  });
});

describe('a Summer decision on the queue', () => {
  it('closes the card item and returns the refilled Inbox', async () => {
    mocks.cards.mockResolvedValue([card('one'), card('two')]);
    await readOvieInbox();
    // Summer has recorded the decision on card one; the queue follows.
    mocks.cards.mockResolvedValue([card('two')]);
    const inbox = await recordOvieInboxDecision({
      cardId: 'one',
      decision: 'approve',
      via: 'web',
    });
    expect(inbox?.cases.map(item => item.id)).toEqual(['summer-card:two']);
    const decided = [...memory.items.values()].find(
      item => item.sourceRef === 'one'
    );
    expect(decided).toMatchObject({
      state: 'decided',
      decision: 'approve',
      decidedVia: 'web',
    });
    expect(memory.eventsOfType('ovie.queue.action')).toHaveLength(1);
    expect(memory.eventsOfType('approval.item.closed')).toHaveLength(1);
  });

  it('returns null and reports when the queue action fails', async () => {
    mocks.queue.current = {
      recordSourceAction: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const inbox = await recordOvieInboxDecision({
      cardId: 'one',
      decision: 'reject',
      via: 'web',
    });
    expect(inbox).toBeNull();
    expect(mocks.captureError).toHaveBeenCalledTimes(1);
  });
});

describe('daily backstop', () => {
  it('runs the same refill forced and reports what it found', async () => {
    mocks.cards.mockResolvedValue([card('missed')]);
    expect(await refillOvieQueueBackstop()).toEqual({
      opened: 1,
      closed: 0,
      open: 1,
    });
  });

  it('fails visibly when a source cannot be read', async () => {
    mocks.cards.mockRejectedValue(new Error('down'));
    await expect(refillOvieQueueBackstop()).rejects.toThrow(
      'Approval queue sources unavailable: summer'
    );
  });
});
