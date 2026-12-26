import { describe, expect, it, vi } from 'vitest';
import { ask, KEY, setup, T0 } from './__tests__/queue-harness';
import {
  APPROVAL_LEASE_MS,
  actionEvent,
  createApprovalQueue,
  OVIE_FOUNDER_QUEUE,
} from './queue';

describe('approval refill recovery', () => {
  it('replays a crash before reconciliation without a forced refill', async () => {
    const { queue, source, memory } = setup([ask('a')]);
    const event = actionEvent(KEY, 'summer:a', null, 'reject');
    vi.spyOn(memory.store, 'listOpen').mockRejectedValueOnce(
      new Error('crash')
    );
    await expect(
      queue.deliverAction(OVIE_FOUNDER_QUEUE, event)
    ).rejects.toThrow('crash');
    expect(memory.events.get(event.id)?.refilledAt).toBeNull();
    await queue.refill(OVIE_FOUNDER_QUEUE);
    expect(source.produce).toHaveBeenCalledTimes(1);
    expect(memory.events.get(event.id)?.refilledAt).toBeTruthy();
  });

  it('allows only one of two servers to refill even on forced inbox reads', async () => {
    const { queue, source, memory } = setup();
    const other = createApprovalQueue({
      store: memory.store,
      producers: [source.producer],
      clock: () => new Date(T0),
    });
    await Promise.all(
      [queue, other].map(server =>
        server.refill(OVIE_FOUNDER_QUEUE, { force: true })
      )
    );
    expect(source.produce).toHaveBeenCalledTimes(1);
  });

  it('leaves failed sources pending until a successful retry', async () => {
    const { queue, source, memory } = setup([ask('a')]);
    const event = actionEvent(KEY, 'summer:a', null, 'approve');
    source.fail(true);
    const result = await queue.deliverAction(OVIE_FOUNDER_QUEUE, event);
    expect(result.failedSources).toEqual(['summer']);
    expect(memory.events.get(event.id)?.refilledAt).toBeNull();
    source.fail(false);
    expect((await queue.refill(OVIE_FOUNDER_QUEUE)).opened).toBe(1);
    expect(memory.events.get(event.id)?.refilledAt).toBeTruthy();
  });

  it('drains an action delivered to another instance during a run', async () => {
    const { queue, source, memory } = setup();
    const other = createApprovalQueue({
      store: memory.store,
      producers: [source.producer],
      clock: () => new Date(T0),
    });
    const event = actionEvent(KEY, 'summer:b', null, 'reject');
    source.produce
      .mockImplementationOnce(async () => {
        await other.deliverAction(OVIE_FOUNDER_QUEUE, event);
        return [];
      })
      .mockImplementationOnce(async () => {
        expect(memory.events.get(event.id)?.refilledAt).toBeNull();
        return [ask('b')];
      });
    await queue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    expect(source.produce).toHaveBeenCalledTimes(2);
    expect(memory.events.get(event.id)?.refilledAt).toBeTruthy();
    expect(await queue.listOpen(OVIE_FOUNDER_QUEUE)).toHaveLength(1);
  });

  it('takes over after expiry and fences a resumed stale writer', async () => {
    const { queue, source, memory } = setup([ask('fresh')]);
    const other = createApprovalQueue({
      store: memory.store,
      producers: [source.producer],
      clock: () => new Date(T0 + APPROVAL_LEASE_MS.default + 1),
    });
    source.produce.mockImplementationOnce(async () => {
      await other.refill(OVIE_FOUNDER_QUEUE);
      return [ask('stale')];
    });
    const event = actionEvent(KEY, 'summer:a', null, 'reject');
    await expect(
      queue.deliverAction(OVIE_FOUNDER_QUEUE, event)
    ).rejects.toThrow('Refill lease lost');
    expect(
      (await queue.listOpen(OVIE_FOUNDER_QUEUE)).map(item => item.sourceRef)
    ).toEqual(['fresh']);
    expect(memory.events.get(event.id)?.refilledAt).toBeTruthy();
  });
});
