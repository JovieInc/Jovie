import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { createMemoryApprovalQueueStore } from '@/lib/approvals/__tests__/queue.test-utils';
import type { ApprovalQueue } from '@/lib/approvals/queue';

interface FakeCard {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  comment: string | null;
  resolution: 'founder' | 'default' | null;
  defaultDecision: 'approve' | 'reject';
}

const hoisted = vi.hoisted(() => ({
  cards: new Map<string, FakeCard>(),
  broken: new Set<string>(),
  captureError: vi.fn(),
  now: Date.parse('2026-12-19T08:00:00.000Z'),
  queue: null as unknown as ApprovalQueue,
  memory: null as unknown as ReturnType<typeof createMemoryApprovalQueueStore>,
}));

function settle(
  id: string,
  decision: 'approve' | 'reject',
  comment: string | null,
  resolution: 'founder' | 'default'
) {
  const card = hoisted.cards.get(id);
  if (!card) return { outcome: 'not_found' as const };
  if (card.status !== 'pending') {
    return { outcome: 'already_decided' as const, card: { ...card } };
  }
  card.status = decision === 'approve' ? 'approved' : 'rejected';
  card.comment = comment;
  card.resolution = resolution;
  return { outcome: 'decided' as const, card: { ...card } };
}

vi.mock('server-only', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: hoisted.captureError }));
vi.mock('./summer-cards.server', () => ({
  submitSummerCard: vi.fn(async (input: { idempotencyKey: string }) => {
    const id = `sc_${input.idempotencyKey.replace('card-key-', '')}`;
    const existing = hoisted.cards.get(id);
    if (existing) return { outcome: 'replayed', card: { ...existing } };
    const card: FakeCard = {
      id,
      status: 'pending',
      comment: null,
      resolution: null,
      defaultDecision: 'reject',
    };
    hoisted.cards.set(id, card);
    return { outcome: 'created', card: { ...card } };
  }),
  decideSummerCard: vi.fn(
    async (input: {
      id: string;
      decision: 'approve' | 'reject';
      comment: string | null;
      resolution?: 'founder' | 'default';
    }) =>
      settle(
        input.id,
        input.decision,
        input.comment,
        input.resolution ?? 'founder'
      )
  ),
  supersedeSummerCard: vi.fn(async (input: { id: string; reason: string }) => {
    const result = settle(
      input.id,
      'reject',
      `Closed by the system, premise superseded: ${input.reason}. No action taken.`,
      'default'
    );
    return result.outcome === 'decided'
      ? { outcome: 'superseded', card: result.card }
      : result;
  }),
  applySummerCardDefaults: vi.fn(async () => {
    const cardIds: string[] = [];
    for (const card of hoisted.cards.values()) {
      if (card.status !== 'pending') continue;
      settle(card.id, card.defaultDecision, 'Decided by default', 'default');
      cardIds.push(card.id);
    }
    return {
      checked: cardIds.length,
      defaulted: cardIds.length,
      approvedByDefault: 0,
      rejectedByDefault: cardIds.length,
      raced: 0,
      cardIds,
    };
  }),
  getSummerCard: vi.fn(async (id: string) => {
    if (hoisted.broken.has(id)) throw new Error('not a valid stored card');
    const card = hoisted.cards.get(id);
    return card ? { ...card } : null;
  }),
  getSummerCardApprovalEvidence: vi.fn(),
}));
vi.mock('@/lib/approvals/queue.server', async () => {
  const { createApprovalQueue } = await import('@/lib/approvals/queue');
  const { createMemoryApprovalQueueStore } = await import(
    '@/lib/approvals/__tests__/queue.test-utils'
  );
  let ids = 0;
  hoisted.memory = createMemoryApprovalQueueStore();
  hoisted.queue = createApprovalQueue({
    store: hoisted.memory.store,
    clock: () => new Date(hoisted.now),
    newId: () => {
      ids += 1;
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
    },
    producers: [
      {
        source: 'summer',
        workspace: 'ov',
        unavailableIssue: 'Summer could not be read.',
        produce: async () =>
          [...hoisted.cards.values()]
            .filter(card => card.status === 'pending')
            .map(card => ({
              sourceRef: card.id,
              revision: 'r1',
              title: `Decide ${card.id}?`,
              recommendation: 'Reject',
              facts: [],
              risk: 'low' as const,
              screenshotUrl: null,
              decisionDefault: null,
              rank: 1,
              createdAt: '2026-12-19T07:00:00.000Z',
              payload: { id: card.id },
            })),
      },
    ],
  });
  return { approvalQueue: hoisted.queue };
});

const {
  applySummerCardDefaults,
  decideSummerCard,
  fileSummerCard,
  reconcileSummerInboxItems,
  settleSummerCards,
  supersedeSummerCard,
} = await import('./summer-card-filing.server');
const { summerCardInputSchema } = await import('./summer-cards');
const { OVIE_FOUNDER_QUEUE } = await import('@/lib/approvals/queue-types');

const NOW = new Date('2026-12-19T08:00:00.000Z');
function input(key: string) {
  return summerCardInputSchema.parse({
    idempotencyKey: `card-key-${key}`,
    kind: 'decision',
    product: 'company',
    title: 'Keep the weekly digest',
    body: 'The weekly digest goes out on Mondays.',
    recommendation: 'Keep it',
  });
}

/** What the Inbox shows on its next read: a forced refill, then open items. */
async function readInbox() {
  await hoisted.queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
  return hoisted.queue.listOpen(OVIE_FOUNDER_QUEUE);
}

function itemFor(cardId: string) {
  return [...hoisted.memory.items.values()].find(
    item => item.sourceRef === cardId
  );
}

function closedPayloadFor(cardId: string) {
  const item = itemFor(cardId);
  return hoisted.memory
    .eventsOfType('approval.item.closed')
    .find(event => event.itemId === item?.id)?.payload;
}

beforeEach(() => {
  hoisted.cards.clear();
  hoisted.broken.clear();
  hoisted.memory.items.clear();
  hoisted.captureError.mockReset();
  vi.restoreAllMocks();
});

describe('fileSummerCard', () => {
  it('opens a newly filed card in the founder inbox before any read', async () => {
    const result = await fileSummerCard(input('a'), NOW);
    expect(result).toMatchObject({ outcome: 'created', card: { id: 'sc_a' } });
    expect(itemFor('sc_a')).toMatchObject({ state: 'open', source: 'summer' });
  });

  it('keeps the filed card when the inbox push fails', async () => {
    vi.spyOn(hoisted.queue, 'refill').mockRejectedValueOnce(
      new Error('queue down')
    );
    await expect(fileSummerCard(input('a'), NOW)).resolves.toMatchObject({
      outcome: 'created',
    });
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Summer card inbox sync failed',
      expect.any(Error),
      { cardId: 'sc_a' }
    );
  });

  it('pushes nothing for a replay', async () => {
    await fileSummerCard(input('a'), NOW);
    const refill = vi.spyOn(hoisted.queue, 'refill');
    await expect(fileSummerCard(input('a'), NOW)).resolves.toMatchObject({
      outcome: 'replayed',
    });
    expect(refill).not.toHaveBeenCalled();
  });
});

describe('Summer card resolved before the inbox is read', () => {
  it('a card the fleet rejects seconds after filing is gone from the next read', async () => {
    await fileSummerCard(input('a'), NOW);
    hoisted.now += 2_200;
    await supersedeSummerCard({ id: 'sc_a', reason: 'duplicate ask' });
    expect(itemFor('sc_a')).toMatchObject({
      state: 'expired',
      decision: null,
      decidedVia: 'default',
    });
    expect(closedPayloadFor('sc_a')).toMatchObject({
      action: 'cancel',
      decidedBy: 'system:summer-card-sync',
      note: expect.stringContaining('duplicate ask'),
    });
    expect(await readInbox()).toEqual([]);
  });

  it('a card settled before its item ever opened never opens one', async () => {
    vi.spyOn(hoisted.queue, 'refill').mockRejectedValueOnce(
      new Error('queue down')
    );
    await fileSummerCard(input('a'), NOW);
    await decideSummerCard({
      id: 'sc_a',
      decision: 'approve',
      comment: 'fleet: covered elsewhere',
      decidedBy: 'summer:fleet',
      resolution: 'default',
    });
    expect(itemFor('sc_a')).toBeUndefined();
    expect(await readInbox()).toEqual([]);
    expect(hoisted.memory.items.size).toBe(0);
  });
});

describe('Summer card resolved after its item opened', () => {
  it('a default deadline closes the read and claimed item with no answer', async () => {
    await fileSummerCard(input('a'), NOW);
    const [open] = await readInbox();
    await hoisted.queue.claim(open!.id, 'session-1');
    await applySummerCardDefaults(NOW);
    expect(itemFor('sc_a')).toMatchObject({
      state: 'expired',
      decision: null,
      decidedVia: 'default',
      claimedBy: null,
    });
    expect(await readInbox()).toEqual([]);
  });

  it('a founder answer recorded on the card closes the item with that answer', async () => {
    await fileSummerCard(input('a'), NOW);
    await decideSummerCard({
      id: 'sc_a',
      decision: 'reject',
      comment: 'Not now',
      decidedBy: 'user_founder',
    });
    expect(itemFor('sc_a')).toMatchObject({
      state: 'decided',
      decision: 'reject',
      decidedVia: 'web',
    });
    expect(closedPayloadFor('sc_a')).toMatchObject({
      action: 'decline',
      note: 'Not now',
    });
  });

  it('leaves a founder answer in flight to the session that holds its lease', async () => {
    await fileSummerCard(input('a'), NOW);
    const [open] = await readInbox();
    await hoisted.queue.claim(open!.id, 'decide-1');
    await decideSummerCard({
      id: 'sc_a',
      decision: 'reject',
      comment: 'Not now',
      decidedBy: 'user_founder',
    });
    await expect(reconcileSummerInboxItems()).resolves.toEqual({
      checked: 1,
      closed: 0,
      failed: 0,
    });
    expect(itemFor('sc_a')).toMatchObject({
      state: 'open',
      claimedBy: 'decide-1',
    });
    await expect(
      hoisted.queue.recordAction({
        itemId: open!.id,
        decision: 'reject',
        via: 'app',
        holder: 'decide-1',
        audit: {
          decidedBy: 'user_founder',
          content: null,
          note: 'Not now',
          traceparent: null,
        },
      })
    ).resolves.toMatchObject({ outcome: 'recorded', duplicate: false });
    expect(itemFor('sc_a')).toMatchObject({
      state: 'decided',
      decidedVia: 'app',
    });
    expect(closedPayloadFor('sc_a')).toMatchObject({
      decidedBy: 'user_founder',
      note: 'Not now',
    });
  });

  it('closes a founder answer once a crashed decision lease lapses', async () => {
    await fileSummerCard(input('a'), NOW);
    const [open] = await readInbox();
    await hoisted.queue.claim(open!.id, 'decide-1');
    await decideSummerCard({
      id: 'sc_a',
      decision: 'approve',
      comment: null,
      decidedBy: 'user_founder',
    });
    expect(itemFor('sc_a')).toMatchObject({ state: 'open' });
    hoisted.now += 10 * 60 * 1000;
    try {
      await expect(reconcileSummerInboxItems()).resolves.toMatchObject({
        closed: 1,
      });
    } finally {
      hoisted.now = NOW.getTime();
    }
    expect(itemFor('sc_a')).toMatchObject({
      state: 'decided',
      decision: 'approve',
    });
  });

  it('the card decision stands when the inbox close fails', async () => {
    await fileSummerCard(input('a'), NOW);
    vi.spyOn(hoisted.queue, 'closeForSource').mockRejectedValueOnce(
      new Error('queue down')
    );
    await expect(
      supersedeSummerCard({ id: 'sc_a', reason: 'gone' })
    ).resolves.toMatchObject({ outcome: 'superseded' });
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Summer card inbox close failed',
      expect.any(Error),
      { cardId: 'sc_a' }
    );
    await expect(reconcileSummerInboxItems()).resolves.toEqual({
      checked: 1,
      closed: 1,
      failed: 0,
    });
  });
});

describe('reconcileSummerInboxItems', () => {
  it('closes open items whose card settled outside the wrappers or is gone', async () => {
    await fileSummerCard(input('settled'), NOW);
    await fileSummerCard(input('gone'), NOW);
    await fileSummerCard(input('pending'), NOW);
    Object.assign(hoisted.cards.get('sc_settled')!, {
      status: 'rejected',
      resolution: 'default',
      comment: 'fleet: auto-rejected',
    });
    hoisted.cards.delete('sc_gone');

    await expect(reconcileSummerInboxItems()).resolves.toEqual({
      checked: 3,
      closed: 2,
      failed: 0,
    });
    expect(itemFor('sc_settled')).toMatchObject({
      state: 'expired',
      decidedVia: 'default',
    });
    expect(itemFor('sc_gone')).toMatchObject({
      state: 'expired',
      decidedVia: null,
    });
    expect(closedPayloadFor('sc_gone')).toMatchObject({
      action: 'cancel',
      decidedBy: 'system:summer-card-sync',
    });
    expect(itemFor('sc_pending')).toMatchObject({ state: 'open' });
    await expect(reconcileSummerInboxItems()).resolves.toEqual({
      checked: 1,
      closed: 0,
      failed: 0,
    });
  });

  it('keeps going past a card it cannot read', async () => {
    await fileSummerCard(input('broken'), NOW);
    await fileSummerCard(input('settled'), NOW);
    hoisted.broken.add('sc_broken');
    hoisted.cards.get('sc_settled')!.status = 'approved';
    hoisted.cards.get('sc_settled')!.resolution = 'default';
    await expect(reconcileSummerInboxItems()).resolves.toEqual({
      checked: 2,
      closed: 1,
      failed: 1,
    });
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Summer inbox reconcile failed',
      expect.any(Error),
      { cardId: 'sc_broken' }
    );
  });
});

describe('settleSummerCards', () => {
  it('applies defaults and reconciles the inbox in one cron step', async () => {
    await fileSummerCard(input('a'), NOW);
    await expect(settleSummerCards(NOW)).resolves.toMatchObject({
      defaulted: 1,
      inbox: { checked: 0, closed: 0, failed: 0 },
    });
    expect(itemFor('sc_a')).toMatchObject({ state: 'expired' });
  });

  it('still reconciles when the defaults fail, then reports the failure', async () => {
    const store = await import('./summer-cards.server');
    vi.mocked(store.applySummerCardDefaults).mockRejectedValueOnce(
      new Error('kv down')
    );
    await fileSummerCard(input('a'), NOW);
    hoisted.cards.get('sc_a')!.status = 'rejected';
    await expect(settleSummerCards(NOW)).rejects.toThrow('kv down');
    expect(itemFor('sc_a')).toMatchObject({ state: 'expired' });
  });
});

describe('Summer card producers', () => {
  const PRODUCERS = [
    'app/api/internal/ovie/summer-cards/route.ts',
    'lib/claim/claim-verification-review.server.ts',
    'lib/customer-voice/reply.server.ts',
    'lib/founder-welcome/server.ts',
    'lib/ovie/design-candidates.server.ts',
    'lib/recovery/server.ts',
  ];

  it.each(PRODUCERS)('%s files through the inbox push', path => {
    const source = readFileSync(join(process.cwd(), path), 'utf8');
    expect(source).toContain('fileSummerCard(');
    expect(source).not.toMatch(/\bsubmitSummerCard\b/u);
  });
});

describe('Summer card writes keep the inbox in step', () => {
  const WRITES = [
    'submitSummerCard',
    'decideSummerCard',
    'supersedeSummerCard',
    'applySummerCardDefaults',
  ];
  // The inbox's own decide path is injected and closes the item itself; the
  // founder's Summer route records the answer on the queue right after.
  const ALLOWED = new Set([
    'lib/ovie/summer-card-filing.server.ts',
    'app/api/ovie/summer-cards/[id]/decision/route.ts',
  ]);

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return name === 'node_modules' ? [] : sources(path);
      }
      return /\.tsx?$/u.test(name) && !/\.test\.tsx?$/u.test(name)
        ? [path]
        : [];
    });
  }

  it('only the filing module and the founder route write cards directly', () => {
    const root = process.cwd();
    const offenders = ['app', 'lib']
      .flatMap(dir => sources(join(root, dir)))
      .filter(path => {
        const source = readFileSync(path, 'utf8');
        const imports = source.matchAll(
          /import\s*\{([^}]*)\}\s*from\s*['"][^'"]*summer-cards\.server['"]/gu
        );
        return [...imports].some(([, names]) =>
          WRITES.some(name =>
            new RegExp(`\\b${name}\\b`, 'u').test(names ?? '')
          )
        );
      })
      .map(path => relative(root, path))
      .filter(path => !ALLOWED.has(path));
    expect(offenders).toEqual([]);
  });
});
