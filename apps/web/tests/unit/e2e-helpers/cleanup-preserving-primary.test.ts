import { describe, expect, it, vi } from 'vitest';
import {
  NO_PRIMARY_ERROR,
  runCleanupPreservingPrimary,
} from '../../e2e/helpers/cleanup-preserving-primary';

/** The spec's try/catch/finally shape, reduced to its control flow. */
async function walk(
  body: () => Promise<void>,
  steps: Parameters<typeof runCleanupPreservingPrimary>[1],
  report = vi.fn()
) {
  let primaryError: unknown = NO_PRIMARY_ERROR;
  try {
    await body();
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    await runCleanupPreservingPrimary(primaryError, steps, report);
  }
}

const billing401 = async () => {
  throw new Error(
    'GET /api/billing/status returned HTTP 401: {"error":"Unauthorized"}'
  );
};

describe('canary cleanup never masks the walk error (JOV-16647)', () => {
  it('a failed sign-in surfaces its own error, not the cleanup 401', async () => {
    const report = vi.fn();
    const reset = vi.fn(async () => undefined);
    await expect(
      walk(
        async () => {
          throw new Error('Timed out waiting for the sign-in code');
        },
        [
          ['release the canary subscription', billing401],
          ['reset the claim canary', reset],
        ],
        report
      )
    ).rejects.toThrow('Timed out waiting for the sign-in code');
    expect(reset).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0]?.[0]).toContain(
      'release the canary subscription: GET /api/billing/status returned HTTP 401'
    );
  });

  it('runs every step after one fails', async () => {
    const order: string[] = [];
    await expect(
      runCleanupPreservingPrimary(
        new Error('walk failed'),
        [
          ['a', async () => void order.push('a')],
          ['b', billing401],
          ['c', async () => void order.push('c')],
        ],
        vi.fn()
      )
    ).resolves.toBeUndefined();
    expect(order).toEqual(['a', 'c']);
  });

  it('a cleanup failure after a passing walk is still red', async () => {
    await expect(
      walk(
        async () => undefined,
        [['release the canary subscription', billing401]]
      )
    ).rejects.toThrow(
      'Canary cleanup failed: release the canary subscription: GET /api/billing/status returned HTTP 401'
    );
  });

  it('passes quietly when walk and cleanup both pass', async () => {
    const report = vi.fn();
    await expect(
      walk(async () => undefined, [['noop', async () => undefined]], report)
    ).resolves.toBeUndefined();
    expect(report).not.toHaveBeenCalled();
  });
});
