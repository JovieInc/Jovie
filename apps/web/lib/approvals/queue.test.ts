import { describe, expect, it, vi } from 'vitest';
import { createMemoryApprovalQueueStore } from './__tests__/queue.test-utils';
import { approvalDedupeKey } from './contract';
import {
  type ApprovalProducer,
  actionEvent,
  approvalQueueKey,
  createApprovalQueue,
  OVIE_FOUNDER_QUEUE,
  type ProducedApproval,
} from './queue';

const T0 = Date.parse('2026-12-06T12:00:00.000Z');
const KEY = approvalQueueKey(OVIE_FOUNDER_QUEUE);

function ask(ref: string, revision = 'r1'): ProducedApproval {
  return {
    sourceRef: ref,
    revision,
    title: `Ship ${ref}?`,
    recommendation: 'Ship it',
    facts: ['One fact'],
    risk: 'low',
    screenshotUrl: null,
    decisionDefault: null,
    rank: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
    payload: { ref, revision },
  };
}

/** A producer whose pending asks the test changes between refills. */
function fakeProducer(initial: ProducedApproval[]) {
  let pending = initial;
  let failing = false;
  const produce = vi.fn(async () => {
    if (failing) throw new Error('source down');
    return pending;
  });
  const producer: ApprovalProducer = {
    source: 'summer',
    workspace: 'ov',
    unavailableIssue: 'Summer could not be read.',
    produce,
  };
  return {
    producer,
    produce,
    set(next: ProducedApproval[]) {
      pending = next;
    },
    fail(value: boolean) {
      failing = value;
    },
  };
}

function setup(initial: ProducedApproval[] = []) {
  const memory = createMemoryApprovalQueueStore();
  const source = fakeProducer(initial);
  let now = T0;
  let ids = 0;
  const queue = createApprovalQueue({
    store: memory.store,
    producers: [source.producer],
    clock: () => new Date(now),
    newId: () => {
      ids += 1;
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
    },
  });
  return {
    memory,
    source,
    queue,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe('approval queue: producers and dedupe', () => {
  it('opens one item per pending ask and re-producing is a no-op', async () => {
    const { queue, memory } = setup([ask('a'), ask('b')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const open = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(open.map(item => item.sourceRef)).toEqual(['a', 'b']);
    expect(open[0]).toMatchObject({
      contract: 'jovie.approval/v1',
      workspace: 'ov',
      recipientUserId: 'ov:founder',
      source: 'summer',
      state: 'open',
      dedupeKey: approvalDedupeKey('summer', 'a', 'r1'),
      deepLink: `/app/ov/inbox/${open[0]?.id}`,
    });
    expect(memory.eventsOfType('approval.item.opened')).toHaveLength(2);
  });

  it('supersedes the old item when a new revision arrives', async () => {
    const { queue, source, memory } = setup([ask('a', 'r1')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.set([ask('a', 'r2')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const open = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(open.map(item => item.revision)).toEqual(['r2']);
    const states = [...memory.items.values()].map(item => item.state).sort();
    expect(states).toEqual(['open', 'superseded']);
    expect(memory.eventsOfType('approval.item.closed')).toHaveLength(1);
  });

  it('expires an item its producer no longer reports', async () => {
    const { queue, source } = setup([ask('a'), ask('b')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.set([ask('b')]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(result.closed).toBe(1);
    const open = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(open.map(item => item.sourceRef)).toEqual(['b']);
  });

  it('keeps a dropped item while a decision holds its lease, then records it', async () => {
    const { queue, source, memory } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    await queue.claim(item!.id, 'decide-1', 60_000);
    // The decision changed the source first (a Linear label came off).
    source.set([]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(memory.items.get(item!.id)?.state).toBe('open');
    const outcome = await queue.recordAction({
      itemId: item!.id,
      decision: 'approve',
      via: 'app',
      holder: 'decide-1',
    });
    expect(outcome.outcome).toBe('recorded');
    expect(memory.items.get(item!.id)?.state).toBe('decided');
  });

  it('keeps a dropped item when the decision claims it after the refill read', async () => {
    const { queue, source, memory } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    // The refill has read its open items; the decision claims and changes
    // the source while the producer's read is in flight.
    source.produce.mockImplementationOnce(async () => {
      await queue.claim(item!.id, 'decide-1', 60_000);
      return [];
    });
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(memory.items.get(item!.id)).toMatchObject({
      state: 'open',
      claimedBy: 'decide-1',
    });
    const outcome = await queue.recordAction({
      itemId: item!.id,
      decision: 'approve',
      via: 'app',
      holder: 'decide-1',
    });
    expect(outcome.outcome).toBe('recorded');
  });

  it('expires a dropped item once its decision lease lapses', async () => {
    const { queue, source, memory, advance } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    await queue.claim(item!.id, 'decide-1', 60_000);
    source.set([]);
    advance(60_001);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(memory.items.get(item!.id)?.state).toBe('expired');
  });

  it('keeps open items and reports the issue when a source fails', async () => {
    const { queue, source } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.fail(true);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(result.issues).toEqual(['Summer could not be read.']);
    expect(result.failedSources).toEqual(['summer']);
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toHaveLength(1);
  });
});

describe('approval queue: action -> event -> refill', () => {
  it('one recorded action triggers exactly one refill run', async () => {
    const { queue, source, memory } = setup([ask('a'), ask('b')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.produce.mockClear();
    const [first] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    source.set([ask('b')]);
    const outcome = await queue.recordAction({
      itemId: first!.id,
      decision: 'approve',
      via: 'web',
    });
    expect(outcome.outcome).toBe('recorded');
    expect(source.produce).toHaveBeenCalledTimes(1);
    expect(memory.eventsOfType('ovie.queue.action')).toHaveLength(1);
    const closed = memory.eventsOfType('approval.item.closed');
    expect(closed.map(event => event.itemId)).toEqual([first!.id]);
  });

  it('coalesces a burst of N actions into 1..N refills, never 0', async () => {
    const refs = ['a', 'b', 'c', 'd', 'e'];
    const { queue, source } = setup(refs.map(ref => ask(ref)));
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.produce.mockClear();
    const open = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    source.set([]);
    const outcomes = await Promise.all(
      open.map(item =>
        queue.recordAction({ itemId: item.id, decision: 'reject', via: 'web' })
      )
    );
    expect(outcomes.every(entry => entry.outcome === 'recorded')).toBe(true);
    const runs = source.produce.mock.calls.length;
    expect(runs).toBeGreaterThanOrEqual(1);
    expect(runs).toBeLessThanOrEqual(refs.length);
    expect(runs).toBeLessThan(refs.length);
  });

  it('refills once for a duplicate delivery of the same event', async () => {
    const { queue, source } = setup([ask('a')]);
    const event = actionEvent(KEY, 'summer:a', null, 'approve');
    const first = await queue.deliverAction(OVIE_FOUNDER_QUEUE, event);
    const second = await queue.deliverAction(OVIE_FOUNDER_QUEUE, event);
    expect(first.ran).toBe(true);
    expect(second.ran).toBe(false);
    expect(source.produce).toHaveBeenCalledTimes(1);
  });

  it('runs no producer when there is no pending action and no force', async () => {
    const { queue, source } = setup([ask('a')]);
    const result = await queue.refill(OVIE_FOUNDER_QUEUE);
    expect(result.ran).toBe(false);
    expect(source.produce).not.toHaveBeenCalled();
  });

  it('a replayed decision returns the recorded one; a different one conflicts', async () => {
    const { queue, source } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    source.set([]);
    const input = { itemId: item!.id, via: 'web' } as const;
    await queue.recordAction({ ...input, decision: 'approve' });
    source.produce.mockClear();
    const replay = await queue.recordAction({ ...input, decision: 'approve' });
    expect(replay).toMatchObject({ outcome: 'recorded', duplicate: true });
    const conflict = await queue.recordAction({ ...input, decision: 'reject' });
    expect(conflict.outcome).toBe('conflict');
    // Neither the replay nor the refused decision is a new action.
    expect(source.produce).not.toHaveBeenCalled();
  });
});

describe('approval queue: never empty while a producer has work', () => {
  it('shows the next ask after an action', async () => {
    const { queue, source } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    // A new ask arrived at the source while the founder was deciding.
    source.set([ask('b')]);
    const outcome = await queue.recordAction({
      itemId: item!.id,
      decision: 'approve',
      via: 'web',
    });
    expect(outcome.outcome).toBe('recorded');
    if (outcome.outcome !== 'recorded') return;
    expect(outcome.open.map(entry => entry.sourceRef)).toEqual(['b']);
  });

  it('fills an empty queue from a source action it never held', async () => {
    const { queue } = setup([ask('a'), ask('b')]);
    const outcome = await queue.recordSourceAction({
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: 'decided-elsewhere',
      decision: 'approve',
      via: 'web',
    });
    expect(outcome.outcome).toBe('not_queued');
    if (outcome.outcome !== 'not_queued') return;
    expect(outcome.open.length).toBeGreaterThan(0);
  });

  it('closes the item for a source ref decided through its own route', async () => {
    const { queue, source } = setup([ask('a'), ask('b')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    source.set([ask('b')]);
    const outcome = await queue.recordSourceAction({
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: 'a',
      decision: 'reject',
      via: 'web',
    });
    expect(outcome).toMatchObject({
      outcome: 'recorded',
      item: { sourceRef: 'a', state: 'decided', decision: 'reject' },
    });
    if (outcome.outcome !== 'recorded') return;
    expect(outcome.open.map(entry => entry.sourceRef)).toEqual(['b']);
  });
});

describe('approval queue: claims and leases', () => {
  it('lets only one session hold an item', async () => {
    const { queue } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    const [first, second] = await Promise.all([
      queue.claim(item!.id, 'session-1', 60_000),
      queue.claim(item!.id, 'session-2', 60_000),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(first?.claimedBy).toBe('session-1');
    expect(second).toBeNull();
    const head = await queue.readHead(OVIE_FOUNDER_QUEUE, {
      holder: 'session-2',
    });
    expect(head).toEqual([]);
    const refused = await queue.recordAction({
      itemId: item!.id,
      decision: 'approve',
      via: 'app',
      holder: 'session-2',
    });
    expect(refused).toMatchObject({ outcome: 'claimed' });
  });

  it('returns a lapsed lease to open for the next session', async () => {
    const { queue, advance, memory } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    await queue.claim(item!.id, 'session-1', 60_000);
    advance(60_001);
    const head = await queue.readHead(OVIE_FOUNDER_QUEUE, {
      holder: 'session-2',
    });
    expect(head.map(entry => entry.id)).toEqual([item!.id]);
    const taken = await queue.claim(item!.id, 'session-2', 60_000);
    expect(taken?.claimedBy).toBe('session-2');
    // The refill clears any lapsed lease it finds.
    advance(60_001);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(memory.items.get(item!.id)).toMatchObject({
      state: 'open',
      claimedBy: null,
      leaseExpiresAt: null,
    });
  });

  it('lets the holder renew and release its own claim', async () => {
    const { queue } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(await queue.claim(item!.id, 'session-1')).not.toBeNull();
    expect(await queue.claim(item!.id, 'session-1')).not.toBeNull();
    expect(await queue.release(item!.id, 'session-2')).toBe(false);
    expect(await queue.release(item!.id, 'session-1')).toBe(true);
    expect(await queue.claim(item!.id, 'session-2')).not.toBeNull();
  });
});

describe('approval queue: source closes', () => {
  const close = {
    state: 'expired',
    decision: null,
    decidedVia: 'default',
    audit: {
      decidedBy: 'system:summer-card-sync',
      content: null,
      note: 'fleet: superseded',
      traceparent: null,
    },
  } as const;

  it('closes the open item for a source ref with its audit line', async () => {
    const { queue, memory } = setup([ask('a')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const closed = await queue.closeForSource({
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: 'a',
      close,
    });
    expect(closed).toMatchObject({
      state: 'expired',
      decision: null,
      decidedVia: 'default',
      decidedAt: new Date(T0).toISOString(),
    });
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toEqual([]);
    const [event] = memory.eventsOfType('approval.item.closed');
    expect(event?.payload).toMatchObject({
      action: 'cancel',
      decidedVia: 'default',
      decidedBy: 'system:summer-card-sync',
      note: 'fleet: superseded',
    });
  });

  it('returns null when nothing is open, and a repeat closes nothing', async () => {
    const { queue, memory } = setup([ask('a')]);
    const input = {
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: 'a',
      close,
    } as const;
    expect(await queue.closeForSource(input)).toBeNull();
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(await queue.closeForSource(input)).not.toBeNull();
    expect(await queue.closeForSource(input)).toBeNull();
    expect(memory.eventsOfType('approval.item.closed')).toHaveLength(1);
  });
});

describe('approval queue: a decision and a lease (formal model approval-inbox)', () => {
  it('a source decision closes the item even while another session holds its lease', async () => {
    const { queue, source } = setup([ask('a'), ask('b')]);
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const [item] = await queue.listOpen(OVIE_FOUNDER_QUEUE);
    expect(
      await queue.claim(item!.id, 'mobile-session', 60_000)
    ).not.toBeNull();
    // Summer's own route already decided the card: the queue only mirrors it.
    source.set([ask('b')]);
    const outcome = await queue.recordSourceAction({
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: 'a',
      decision: 'approve',
      via: 'web',
    });
    expect(outcome).toMatchObject({
      outcome: 'recorded',
      item: { sourceRef: 'a', state: 'decided', decision: 'approve' },
    });
    if (outcome.outcome !== 'recorded') return;
    // No ghost card: the returned Inbox no longer shows the decided card.
    expect(outcome.open.map(entry => entry.sourceRef)).toEqual(['b']);
    // The lease holder then settles on the recorded decision, never a second one.
    const late = await queue.recordAction({
      itemId: item!.id,
      decision: 'reject',
      via: 'app',
      holder: 'mobile-session',
      sourceDecided: true,
    });
    expect(late).toMatchObject({ outcome: 'conflict' });
  });

  it('a queue decision never lands under a lease taken after its lease check', async () => {
    const memory = createMemoryApprovalQueueStore();
    const source = fakeProducer([ask('a')]);
    let raced = false;
    const store = {
      ...memory.store,
      // Another session claims between the read and the close.
      async get(id: string) {
        const item = await memory.store.get(id);
        if (item && item.state === 'open' && !raced) {
          raced = true;
          await memory.store.claim(
            id,
            'session-2',
            new Date(T0).toISOString(),
            new Date(T0 + 60_000).toISOString()
          );
        }
        return item;
      },
    };
    const queue = createApprovalQueue({
      store,
      producers: [source.producer],
      clock: () => new Date(T0),
      newId: () => '00000000-0000-4000-8000-000000000001',
    });
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    const outcome = await queue.recordAction({
      itemId: '00000000-0000-4000-8000-000000000001',
      decision: 'approve',
      via: 'app',
      holder: 'session-1',
    });
    expect(outcome).toMatchObject({ outcome: 'claimed' });
    expect(
      memory.items.get('00000000-0000-4000-8000-000000000001')
    ).toMatchObject({ state: 'open', claimedBy: 'session-2' });
  });
});
