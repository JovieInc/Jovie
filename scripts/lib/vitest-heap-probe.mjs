import { afterAll, beforeAll, expect } from 'vitest';

function heap() {
  globalThis.gc();
  return process.memoryUsage().heapUsed;
}

let initial;
beforeAll(() => {
  initial = heap();
});
afterAll(() => {
  const growth = (heap() - initial) / 2 ** 20;
  console.log(
    `heap growth: ${growth.toFixed(1)} MiB ${expect.getState().testPath}`
  );
});
