/**
 * Required source workers partition the same trusted-base guard selection.
 * The version lets older base revisions retain one full, unsharded proof
 * during rollout instead of pretending they understand a partial run.
 */
export const SOURCE_GUARD_SHARD_VERSION = 1;

/** @typedef {{index: number, count: number}} SourceGuardShard */

/** @param {string | undefined} value @returns {SourceGuardShard | undefined} */
export function parseSourceGuardShard(value) {
  if (value === undefined) return undefined;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/u.exec(value);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || !Number.isSafeInteger(index) || index > count || count > 64) {
    throw new Error(`Invalid source guard shard: ${JSON.stringify(value)}`);
  }
  return { index, count };
}

/** Only immutable commits may define a required source shard's input set.
 * @param {string | undefined} value @returns {string | undefined}
 */
export function parseSourceGuardBase(value) {
  if (value !== undefined && !/^[0-9a-f]{40}$/u.test(value)) {
    throw new Error(`Invalid source guard base: ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * Preserve list order and atomic entries (including coverage-test groups).
 * Every worker uses the complete list before partitioning; the union is
 * exactly the original workload, even when there are fewer entries than jobs.
 * @template T
 * @param {readonly T[]} entries
 * @param {SourceGuardShard} [shard]
 * @returns {T[]}
 */
export function partitionSourceGuardEntries(entries, shard) {
  if (!shard) return [...entries];
  return entries.filter((_, index) => index % shard.count === shard.index - 1);
}

/**
 * Guards whose runners partition their own work per worker, so every worker
 * runs the guard on a distinct partition. Script contracts, merge-group unit
 * guards, and the 62-file web source-read suite (82s on one shard, 2026-12-10
 * PR-head run 48529275568) are the CPU-heavy members. Other guards run once.
 * No guard is removed from the complete required matrix.
 */
/** @type {readonly string[]} */
export const INTERNALLY_SHARDED_GUARDS = Object.freeze([
  'script-contracts',
  'merge-group-unit-guards',
  'web-source-read-tests',
]);

/**
 * @param {readonly {id: string, command: string}[]} guards
 * @param {SourceGuardShard} [shard]
 * @param {string} [base]
 * @returns {{id: string, command: string}[]}
 */
export function shardSourceGuards(guards, shard, base) {
  if (!shard && base === undefined) return [...guards];
  const label = shard ? `${shard.index}/${shard.count}` : undefined;
  return guards.flatMap((guard, index) => {
    if (INTERNALLY_SHARDED_GUARDS.includes(guard.id)) {
      // Appending a runner flag to a shell chain would shard only its tail.
      if (/[;&|\n\r]/u.test(guard.command)) {
        throw new Error(
          `Source guard ${guard.id}: cannot shard compound command`
        );
      }
      const flags = [
        ...(label ? [`--shard=${label}`] : []),
        ...(guard.id === 'script-contracts' && base ? [`--base=${base}`] : []),
      ];
      return [{ ...guard, command: [guard.command, ...flags].join(' ') }];
    }
    if (guard.id === 'merged-with-base-invariants') {
      return [
        {
          ...guard,
          command: [
            ...(label ? [`JOVIE_SOURCE_POOL_SHARD=${label}`] : []),
            ...(base
              ? [
                  `JOVIE_SOURCE_POOL_BASE=${base}`,
                  `SOURCE_GUARD_TRUSTED_REF=${base}`,
                ]
              : []),
            guard.command,
          ].join(' '),
        },
      ];
    }
    return !shard || index % shard.count === shard.index - 1 ? [guard] : [];
  });
}
