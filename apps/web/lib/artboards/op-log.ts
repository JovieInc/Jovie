/**
 * Typed artboard op-log (JOV-17677), generalized from the homepage hero board.
 *
 * A board is an append-only list of frozen revisions. Every edit names the
 * revision it was made against (compare-and-swap) and appends exactly one new
 * revision. Restore never rewrites history: it appends a revision whose state
 * is a copy of an earlier one. Each board kind supplies only its reducer.
 */

export type OpLogRevision<State, Operation> = Readonly<{
  revision: number;
  parentRevision: number | null;
  restoredFrom: number | null;
  operation: Operation | RestoreOperation | null;
  state: State;
}>;

export type RestoreOperation = Readonly<{ type: 'restore'; revision: number }>;

export type OpLog<State, Operation> = Readonly<{
  head: OpLogRevision<State, Operation>;
  history: readonly OpLogRevision<State, Operation>[];
}>;

export type OpLogReduce<State, Operation, Reason extends string> = (
  state: State,
  operation: Operation
) => { ok: true; state: State } | { ok: false; reason: Reason };

export type OpLogEditResult<State, Operation, Reason extends string> =
  | { ok: true; log: OpLog<State, Operation> }
  | { ok: false; reason: Reason | 'stale-revision' | 'unknown-revision' };

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function createOpLog<State, Operation>(
  state: State
): OpLog<State, Operation> {
  const head: OpLogRevision<State, Operation> = deepFreeze({
    revision: 1,
    parentRevision: null,
    restoredFrom: null,
    operation: null,
    state,
  });
  return Object.freeze({ head, history: Object.freeze([head]) });
}

/** Rebuild a log from persisted revisions (ascending, contiguous from 1). */
export function hydrateOpLog<State, Operation>(
  revisions: readonly OpLogRevision<State, Operation>[]
): OpLog<State, Operation> {
  if (revisions.length === 0) throw new Error('An op-log needs revision 1');
  revisions.forEach((revision, index) => {
    if (revision.revision !== index + 1) {
      throw new Error('Op-log revisions must be contiguous from 1');
    }
  });
  const history = Object.freeze(revisions.map(r => deepFreeze({ ...r })));
  const head = history.at(-1);
  if (!head) throw new Error('An op-log needs revision 1');
  return Object.freeze({ head, history });
}

/**
 * Apply one operation against an expected head revision. The store must
 * atomically compare its persisted head and insert the returned head.
 */
export function editOpLog<State, Operation, Reason extends string>(
  log: OpLog<State, Operation>,
  expectedRevision: number,
  operation: Operation | RestoreOperation,
  reduce: OpLogReduce<State, Operation, Reason>,
  options: {
    /** Derive the restored state, e.g. to stamp per-revision provenance. */
    readonly restoreState?: (restored: State, current: State) => State;
  } = {}
): OpLogEditResult<State, Operation, Reason> {
  if (expectedRevision !== log.head.revision) {
    return { ok: false, reason: 'stale-revision' };
  }

  let state: State;
  let restoredFrom: number | null = null;
  if (isRestore(operation)) {
    const previous = log.history.find(r => r.revision === operation.revision);
    if (!previous) return { ok: false, reason: 'unknown-revision' };
    state = options.restoreState
      ? options.restoreState(previous.state, log.head.state)
      : previous.state;
    restoredFrom = previous.revision;
  } else {
    const next = reduce(log.head.state, operation as Operation);
    if (!next.ok) return next;
    state = next.state;
  }

  const head: OpLogRevision<State, Operation> = deepFreeze({
    revision: log.head.revision + 1,
    parentRevision: log.head.revision,
    restoredFrom,
    operation,
    state,
  });
  return {
    ok: true,
    log: Object.freeze({
      head,
      history: Object.freeze([...log.history, head]),
    }),
  };
}

function isRestore(operation: unknown): operation is RestoreOperation {
  return (
    typeof operation === 'object' &&
    operation !== null &&
    (operation as { type?: unknown }).type === 'restore'
  );
}
