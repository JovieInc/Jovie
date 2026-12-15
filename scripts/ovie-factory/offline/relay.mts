const repository = 'JovieInc/Jovie';
const interval = 15 * 60_000;
const maxHubAttempts = 3;
const operations = ['dispatch', 'watch'] as const;
type Operation = (typeof operations)[number];
type Source = 'hub' | 'github-schedule' | 'gem';
type Phase =
  | 'reserved'
  | 'rejected'
  | 'unknown'
  | 'accepted'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'blocked';

export type Receipt = Readonly<{
  key: string;
  source: Source;
  phase: Phase;
  attempt: number;
  at: number;
  runId?: number;
}>;

type Request = Readonly<{
  method: 'POST';
  path: string;
  body: string;
  redirect: 'error';
}>;

type MockGrant = {
  repository: typeof repository;
  actions: 'write';
  expiresAt: number;
};

export type Simulation = {
  now: () => number;
  signer: (scope: {
    repository: typeof repository;
    actions: 'write';
  }) => Promise<MockGrant>;
  transport: (
    request: Request,
    grant: MockGrant
  ) => Promise<{ status: number; runId?: number }>;
};

export function guardDeployment(plan: unknown = null) {
  if (
    !plan ||
    typeof plan !== 'object' ||
    Object.getPrototypeOf(plan) !== Object.prototype ||
    Reflect.ownKeys(plan).length !== 1 ||
    Object.getOwnPropertyDescriptor(plan, 'mode')?.value !==
      'offline-simulation'
  )
    throw new Error('Deployment denied: offline simulation only');
}

function requestFor(operation: Operation): Request {
  return Object.freeze({
    method: 'POST',
    path: `/repos/${repository}/actions/workflows/ovie-${operation}.yml/dispatches`,
    body: JSON.stringify(
      operation === 'dispatch'
        ? { ref: 'main', inputs: { mode: 'live' } }
        : { ref: 'main' }
    ),
    redirect: 'error',
  });
}

function validRun(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
}

export function createSimulation(mock: Simulation, plan?: unknown) {
  guardDeployment(plan);
  const binding = Object.freeze({});
  const slots = new Map<string, Receipt>();
  const runs = new Map<number, string>();
  const history: Receipt[] = [];
  let enabled = true;

  function record(receipt: Receipt): Receipt {
    const next = Object.freeze(receipt);
    slots.set(next.key, next);
    if (next.runId) runs.set(next.runId, next.key);
    history.push(next);
    return next;
  }

  function transition(current: Receipt, phase: Phase, runId = current.runId) {
    if (slots.get(current.key) !== current)
      throw new Error('Stale reservation');
    if (
      runId !== undefined &&
      (!validRun(runId) || (runs.has(runId) && runs.get(runId) !== current.key))
    )
      throw new Error('Invalid run correlation');
    return record({ ...current, phase, runId, at: mock.now() });
  }

  function reserve(source: Source, operation: Operation) {
    if (!operations.includes(operation))
      throw new Error('Unsupported operation');
    const at = mock.now();
    if (!Number.isSafeInteger(at) || at < 0) throw new Error('Invalid clock');
    const key = `${repository}:${operation}:${Math.floor(at / interval)}`;
    const prior = slots.get(key);
    if (prior && prior.phase !== 'rejected' && prior.phase !== 'blocked')
      return;
    if (source === 'hub' && prior && prior.attempt >= maxHubAttempts) return;
    return record({
      key,
      source,
      phase: 'reserved',
      attempt: (prior?.attempt ?? 0) + 1,
      at,
    });
  }

  async function send(operation: Operation, args: unknown[]) {
    if (args.length || !enabled) throw new Error('Relay denied');
    const claim = reserve('hub', operation);
    if (!claim) return 'duplicate';
    let grant: MockGrant;
    try {
      grant = await mock.signer({ repository, actions: 'write' });
    } catch {
      return transition(claim, 'rejected');
    }
    if (
      !enabled ||
      Math.floor(mock.now() / interval) !== Math.floor(claim.at / interval)
    )
      return transition(claim, 'blocked');
    if (
      !grant ||
      Object.getPrototypeOf(grant) !== Object.prototype ||
      Reflect.ownKeys(grant).length !== 3 ||
      grant.repository !== repository ||
      grant.actions !== 'write' ||
      !Number.isSafeInteger(grant.expiresAt) ||
      grant.expiresAt <= mock.now() ||
      grant.expiresAt > claim.at + 3600000
    )
      return transition(claim, 'rejected');
    try {
      const response = await mock.transport(requestFor(operation), grant);
      if (response.status === 200 && validRun(response.runId))
        return transition(claim, 'accepted', response.runId);
      if (response.status === 204) return transition(claim, 'accepted');
      if ([400, 401, 403, 404, 422].includes(response.status))
        return transition(claim, 'rejected');
    } catch {
      return transition(claim, 'unknown');
    }
    return transition(claim, 'unknown');
  }

  const methods = Object.freeze(
    Object.assign(Object.create(null) as object, {
      dispatch: (...args: unknown[]) => send('dispatch', args),
      watch: (...args: unknown[]) => send('watch', args),
    })
  );

  return {
    binding,
    connect(caller: unknown) {
      if (caller !== binding || !enabled)
        throw new Error('Unauthorized caller');
      return methods;
    },
    rollback() {
      enabled = false;
    },
    backstop(
      source: Exclude<Source, 'hub'>,
      operation: Operation,
      runId: number
    ) {
      if (source !== 'github-schedule' && source !== 'gem')
        throw new Error('Unknown backstop');
      if (!validRun(runId)) throw new Error('Invalid run');
      if (runs.has(runId)) return 'duplicate';
      const claim = reserve(source, operation);
      return claim ? transition(claim, 'accepted', runId) : 'duplicate';
    },
    reconcile(
      claim: Receipt,
      matches: readonly {
        key: string;
        attempt: number;
        ref: string;
        runId: number;
      }[]
    ) {
      if (
        !['unknown', 'accepted'].includes(claim.phase) ||
        claim.runId !== undefined
      )
        throw new Error('Not awaiting correlation');
      const match = matches[0];
      if (
        matches.length !== 1 ||
        !match ||
        match.key !== claim.key ||
        match.attempt !== claim.attempt ||
        match.ref !== 'main' ||
        !validRun(match.runId)
      )
        throw new Error('Invalid or ambiguous run evidence');
      return transition(claim, 'accepted', match.runId);
    },
    start(runId: number) {
      const claim = slots.get(runs.get(runId) ?? '');
      if (!claim || claim.phase !== 'accepted') return 'denied';
      return transition(claim, 'running');
    },
    finish(runId: number, outcome: 'succeeded' | 'failed') {
      const claim = slots.get(runs.get(runId) ?? '');
      if (
        !claim ||
        claim.phase !== 'running' ||
        !['succeeded', 'failed'].includes(outcome)
      )
        throw new Error('Unmatched completion');
      return transition(claim, outcome);
    },
    receipts: () => history.slice(),
  };
}
