import { describe, expect, it } from 'vitest';
import { createMemoryApprovalQueueStore } from './__tests__/queue.test-utils';
import {
  APPROVAL_EXPIRY_ACTOR,
  type ApprovalProducer,
  createApprovalQueue,
  OVIE_FOUNDER_QUEUE,
  type ProducedApproval,
} from './queue';

const T0 = Date.parse('2026-12-18T12:00:00.000Z');
const TRACE = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';

function ask(overrides: Partial<ProducedApproval> = {}): ProducedApproval {
  return {
    sourceRef: 'card-1',
    revision: 'r1',
    title: 'Buy the domain?',
    recommendation: 'Yes',
    facts: ['$12'],
    risk: 'low',
    screenshotUrl: null,
    decisionDefault: null,
    rank: 1,
    createdAt: '2026-12-18T11:00:00.000Z',
    payload: {},
    ...overrides,
  };
}

function setup(asks: ProducedApproval[]) {
  const memory = createMemoryApprovalQueueStore();
  let pending = asks;
  let now = T0;
  let ids = 0;
  const producer: ApprovalProducer = {
    source: 'summer',
    workspace: 'ov',
    unavailableIssue: 'Summer could not be read.',
    produce: async () => pending,
  };
  const queue = createApprovalQueue({
    store: memory.store,
    producers: [producer],
    clock: () => new Date(now),
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  });
  return {
    memory,
    queue,
    set(next: ProducedApproval[]) {
      pending = next;
    },
    advance(ms: number) {
      now += ms;
    },
  };
}

describe('approval queue: standards fields (JOV-17585)', () => {
  it('stores the item type, actor, origin, evidence, spend and trace', async () => {
    const { queue, memory } = setup([
      ask({
        risk: 'spend',
        actor: { kind: 'agent', id: 'JOVI-445', displayName: 'Inbox crew' },
        origin: {
          protocol: 'mcp',
          taskId: 'task-1',
          contextId: null,
          requestState: 'opaque',
        },
        evidence: [{ kind: 'text', text: 'Quote attached' }],
        spend: {
          amount: '12.00',
          currency: 'USD',
          payee: 'Registrar',
          constraints: [],
          expiresAt: null,
        },
        traceparent: TRACE,
      }),
    ]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(item).toMatchObject({
      itemType: 'ov.summer.card',
      actor: { kind: 'agent', id: 'JOVI-445' },
      origin: { protocol: 'mcp', taskId: 'task-1' },
      evidence: [{ kind: 'text', text: 'Quote attached' }],
      spend: { amount: '12.00', currency: 'USD' },
      traceparent: TRACE,
    });
    expect(
      memory.eventsOfType('approval.item.opened')[0]?.payload
    ).toMatchObject({ itemType: 'ov.summer.card', traceparent: TRACE });
  });

  it('drops a guarded approve default but still opens the item', async () => {
    const { queue } = setup([
      ask({
        risk: 'outbound',
        decisionDefault: {
          decision: 'approve',
          summary: 'Send it',
          deadline: '2026-12-19T00:00:00.000Z',
        },
      }),
    ]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(item?.decisionDefault).toBeNull();
    expect(result.opened).toBe(1);
    expect(result.issues).toEqual([
      'summer asked to approve a guarded item by default; it waits for an explicit answer.',
    ]);
  });

  it('keeps a low-risk approve default and a guarded reject default', async () => {
    const deadline = '2026-12-19T00:00:00.000Z';
    const { queue } = setup([
      ask({
        sourceRef: 'low',
        decisionDefault: { decision: 'approve', summary: 'Ship', deadline },
      }),
      ask({
        sourceRef: 'guarded',
        risk: 'spend',
        decisionDefault: { decision: 'reject', summary: 'Skip', deadline },
      }),
    ]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const open = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(open.map(item => item.decisionDefault?.decision)).toEqual([
      'approve',
      'reject',
    ]);
    expect(result.issues).toEqual([]);
  });

  it('refuses an item type the workspace does not register', async () => {
    const { queue } = setup([ask({ itemType: 'customer.profile-approval' })]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toEqual([]);
    expect(result.issues).toEqual([
      'summer sent an item type the ov inbox does not register.',
    ]);
  });

  it('closes an ask past its expiry as expired, answered cancel, with an audit line', async () => {
    const { queue, memory, advance } = setup([
      ask({ expiresAt: '2026-12-18T13:00:00.000Z' }),
    ]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toHaveLength(1);
    advance(60 * 60 * 1000);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(result.closed).toBe(1);
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toEqual([]);
    expect(
      memory.eventsOfType('approval.item.closed')[0]?.payload
    ).toMatchObject({
      state: 'expired',
      action: 'cancel',
      decidedBy: APPROVAL_EXPIRY_ACTOR,
    });
    // The producer still reporting it never reopens the same ask.
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toEqual([]);
    expect(memory.eventsOfType('approval.item.opened')).toHaveLength(1);
  });

  it('records who decided, the wire action and the trace on the closed event', async () => {
    const { queue, memory } = setup([ask()]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    const outcome = await queue.recordAction({
      itemId: item?.id ?? '',
      decision: 'reject',
      via: 'web',
      audit: {
        decidedBy: 'founder-1',
        content: null,
        note: 'Too expensive',
        traceparent: TRACE,
      },
    });
    expect(outcome.outcome).toBe('recorded');
    expect(memory.eventsOfType('approval.item.closed')[0]?.payload).toEqual({
      dedupeKey: item?.dedupeKey,
      state: 'decided',
      decision: 'reject',
      action: 'decline',
      decidedVia: 'web',
      decidedBy: 'founder-1',
      content: null,
      note: 'Too expensive',
      traceparent: TRACE,
    });
  });

  it('refuses an oversized opaque request state', async () => {
    const { queue } = setup([
      ask({
        origin: {
          protocol: 'mcp',
          taskId: null,
          contextId: null,
          requestState: 'x'.repeat(4097),
        },
      }),
    ]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toEqual([]);
    expect(result.issues).toHaveLength(1);
  });
});
