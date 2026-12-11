import assert from 'node:assert/strict';
import { INTERNALLY_SHARDED_GUARDS } from '../ci-source-guard-shard.mjs';

const POOL_SHARDED_GUARDS = ['merged-with-base-invariants'];

/**
 * Guards every required worker runs on a distinct partition, so their ids never
 * belong to the atomically partitioned remainder.
 * @param {readonly string[]} expected all required guard ids
 * @returns {string[]}
 */
export function internallyShardedGuards(expected) {
  const ids = [...INTERNALLY_SHARDED_GUARDS, ...POOL_SHARDED_GUARDS];
  assert.deepEqual(
    ids.filter(id => !expected.includes(id)),
    [],
    'internally sharded guards must exist in the required matrix'
  );
  return ids.sort();
}
