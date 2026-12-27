/**
 * Work started through scheduleAfter ends in the test file that started it
 * (JOV-18210). Before, a publication notice finished inside the next file of
 * the shared worker, met that file's mocks and failed an unrelated change.
 */
import { describe, expect, it } from 'vitest';

// Outside a request, as in every unit test: `after` throws, the fallback runs.
import { scheduleAfter } from '@/lib/next/schedule-after';
import { settleDetachedWork } from '../../../settle-detached-work';

const later = (run: () => unknown) =>
  new Promise(resolve => setTimeout(resolve, 5)).then(run);
const microtask = () => Promise.resolve();

describe('settleDetachedWork', () => {
  it('waits for work nobody awaited, and for work that work starts', async () => {
    const done: string[] = [];
    scheduleAfter(() =>
      later(() => {
        done.push('first');
        scheduleAfter(() => later(() => done.push('second')));
      })
    );
    await microtask();
    await settleDetachedWork();
    expect(done).toEqual(['first', 'second']);
  });

  it('throws the failure where the work was started', async () => {
    scheduleAfter(() =>
      later(() => {
        throw new Error('notice failed');
      })
    );
    await microtask();
    await expect(settleDetachedWork()).rejects.toThrow('notice failed');
    await expect(settleDetachedWork()).resolves.toBeUndefined();
  });

  it('gives up on work that never ends', async () => {
    let finish = () => {};
    scheduleAfter(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    await microtask();
    await expect(settleDetachedWork(10)).resolves.toBeUndefined();
    finish();
    await settleDetachedWork();
  });
});
