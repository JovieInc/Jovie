import { describe, expect, it } from 'vitest';
import {
  createOpLog,
  editOpLog,
  hydrateOpLog,
  type OpLogReduce,
} from './op-log';

type Op = { type: 'add'; value: number } | { type: 'fail' };
type State = { total: number; stamp?: string };

const reduce: OpLogReduce<State, Op, 'refused'> = (state, op) =>
  op.type === 'add'
    ? { ok: true, state: { total: state.total + op.value } }
    : { ok: false, reason: 'refused' };

describe('artboard op-log', () => {
  it('starts at a frozen revision 1', () => {
    const log = createOpLog<State, Op>({ total: 0 });
    expect(log.head).toEqual({
      revision: 1,
      parentRevision: null,
      restoredFrom: null,
      operation: null,
      state: { total: 0 },
    });
    expect(Object.isFrozen(log.head.state)).toBe(true);
    expect(log.history).toEqual([log.head]);
  });

  it('appends one revision per edit against the expected head', () => {
    const start = createOpLog<State, Op>({ total: 0 });
    const first = editOpLog(start, 1, { type: 'add', value: 2 }, reduce);
    if (!first.ok) throw new Error(first.reason);
    expect(first.log.head).toMatchObject({
      revision: 2,
      parentRevision: 1,
      restoredFrom: null,
      state: { total: 2 },
    });
    expect(first.log.history).toHaveLength(2);
    expect(start.history).toHaveLength(1);
    expect(editOpLog(first.log, 1, { type: 'add', value: 1 }, reduce)).toEqual({
      ok: false,
      reason: 'stale-revision',
    });
    expect(editOpLog(first.log, 2, { type: 'fail' }, reduce)).toEqual({
      ok: false,
      reason: 'refused',
    });
  });

  it('restores by appending a copy of an earlier revision', () => {
    let log = createOpLog<State, Op>({ total: 0 });
    for (const value of [1, 2]) {
      const next = editOpLog(
        log,
        log.head.revision,
        { type: 'add', value },
        reduce
      );
      if (!next.ok) throw new Error(next.reason);
      log = next.log;
    }
    const restored = editOpLog(
      log,
      3,
      { type: 'restore', revision: 2 },
      reduce
    );
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.log.head).toMatchObject({
      revision: 4,
      parentRevision: 3,
      restoredFrom: 2,
      state: { total: 1 },
    });
    const stamped = editOpLog(
      log,
      3,
      { type: 'restore', revision: 1 },
      reduce,
      {
        restoreState: (prev, current) => ({
          ...prev,
          stamp: `from ${current.total}`,
        }),
      }
    );
    if (!stamped.ok) throw new Error(stamped.reason);
    expect(stamped.log.head.state).toEqual({ total: 0, stamp: 'from 3' });
    expect(editOpLog(log, 3, { type: 'restore', revision: 9 }, reduce)).toEqual(
      {
        ok: false,
        reason: 'unknown-revision',
      }
    );
  });

  it('hydrates only contiguous persisted revisions', () => {
    const log = createOpLog<State, Op>({ total: 0 });
    const next = editOpLog(log, 1, { type: 'add', value: 5 }, reduce);
    if (!next.ok) throw new Error(next.reason);
    const hydrated = hydrateOpLog<State, Op>(next.log.history);
    expect(hydrated.head.revision).toBe(2);
    expect(Object.isFrozen(hydrated.head)).toBe(true);
    expect(() => hydrateOpLog<State, Op>([])).toThrow(/revision 1/);
    expect(() => hydrateOpLog<State, Op>([next.log.head])).toThrow(
      /contiguous/
    );
  });
});
