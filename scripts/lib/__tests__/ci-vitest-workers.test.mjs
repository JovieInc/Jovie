import assert from 'node:assert/strict';
import test from 'node:test';
import { ciVitestMaxWorkers } from '../ci-vitest-workers.mjs';

test('caps workers by 16 GiB runner and 3072 MB heaps', () => {
  assert.equal(
    ciVitestMaxWorkers({
      heapMb: 3072,
      runnerRamMb: 16 * 1024,
      headroomMb: 4096,
      cpus: 8,
    }),
    4
  );
});

test('never returns zero', () => {
  assert.equal(
    ciVitestMaxWorkers({
      heapMb: 8192,
      runnerRamMb: 8192,
      headroomMb: 4096,
      cpus: 4,
    }),
    1
  );
});
