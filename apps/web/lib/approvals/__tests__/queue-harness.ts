import { vi } from 'vitest';
import {
  type ApprovalProducer,
  approvalQueueKey,
  createApprovalQueue,
  OVIE_FOUNDER_QUEUE,
  type ProducedApproval,
} from '../queue';
import { createMemoryApprovalQueueStore } from './queue.test-utils';
export const T0 = Date.parse('2026-12-06T12:00:00.000Z');
export const KEY = approvalQueueKey(OVIE_FOUNDER_QUEUE);

export function ask(ref: string, revision = 'r1'): ProducedApproval {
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
export function fakeProducer(initial: ProducedApproval[]) {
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

export function setup(initial: ProducedApproval[] = []) {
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
