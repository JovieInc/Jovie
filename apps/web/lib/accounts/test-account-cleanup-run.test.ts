// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ovie/linear-coordination-live', () => ({
  linearGraphql: vi.fn(),
}));

const {
  fileTestAccountCleanupRepair,
  isTestAccountCleanupSlot,
  runScheduledTestAccountCleanup,
  TEST_ACCOUNT_CLEANUP_REPAIR_FINGERPRINT,
  testAccountCleanupCronJob,
} = await import('./test-account-cleanup-run.server');

const runNow = async (
  _name: string,
  fn: () => Promise<Record<string, unknown>>
) => fn();

describe('test-account cleanup schedule', () => {
  it('runs only in the first half hour of its four UTC hours', () => {
    expect(isTestAccountCleanupSlot(new Date('2026-11-20T01:00:00Z'))).toBe(
      true
    );
    expect(isTestAccountCleanupSlot(new Date('2026-11-20T19:29:00Z'))).toBe(
      true
    );
    expect(isTestAccountCleanupSlot(new Date('2026-11-20T19:30:00Z'))).toBe(
      false
    );
    expect(isTestAccountCleanupSlot(new Date('2026-11-20T10:00:00Z'))).toBe(
      false
    );
  });

  it('skips outside a slot without sweeping', async () => {
    const sweep = vi.fn();
    expect(
      await testAccountCleanupCronJob(
        new Date('2026-11-20T10:05:00Z'),
        runNow,
        sweep
      )
    ).toEqual({ success: true, skipped: true });
    expect(sweep).not.toHaveBeenCalled();
  });

  it('reports the sweep counts in a slot', async () => {
    const sweep = vi.fn().mockResolvedValue({
      leased: {
        removed: 2,
        matched: 2,
        leasesClosed: 3,
        skippedBilling: 0,
        skippedUploads: 0,
      },
      grants: { revoked: 1, byKind: { seed_chat: 1 } },
      legacy: {
        'dogfood-tmp': { matched: 1, skippedBilling: 0, skippedUploads: 0 },
        'prodcert-run': { matched: 40, skippedBilling: 0, skippedUploads: 0 },
      },
    });
    const result = await testAccountCleanupCronJob(
      new Date('2026-11-20T07:01:00Z'),
      runNow,
      sweep
    );
    expect(result).toMatchObject({
      removed: 2,
      leasesClosed: 3,
      grantsEnded: 1,
      legacyAwaitingReview: { 'prodcert-run': { matched: 40 } },
    });
  });
});

describe('runScheduledTestAccountCleanup', () => {
  it('applies only the leased family and counts the legacy ones read only', async () => {
    const calls: Array<{ apply: boolean; family: string }> = [];
    const empty = {
      mode: 'dry-run',
      cutoff: '',
      candidates: 0,
      matched: 0,
      skippedNotEphemeral: 0,
      skippedBilling: 0,
      skippedUploads: 0,
      removed: 0,
      sample: [],
    };
    // The db stub records each sweep's options through the report runner.
    const cleanup = await import('./dogfood-tmp-cleanup');
    const spy = vi
      .spyOn(cleanup, 'runDogfoodTmpCleanup')
      .mockImplementation(async (_db, options) => {
        calls.push({ apply: options.apply, family: options.family ?? '' });
        return empty as never;
      });
    const log = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    const atomic = vi
      .fn()
      .mockResolvedValue({ revoked: 1, byKind: { admin: 1 } });
    const closeClaimCard = vi.fn();
    await runScheduledTestAccountCleanup({
      db: { atomic },
      graphql: vi.fn(),
      afterRemoval: vi.fn(),
      closeClaimCard,
      now: new Date('2026-11-20T07:00:00Z'),
    });
    expect(calls).toEqual([
      { apply: true, family: 'leased' },
      { apply: false, family: 'dogfood-tmp' },
      { apply: false, family: 'prodcert-run' },
    ]);
    expect(spy.mock.calls[0]?.[1]).toMatchObject({ closeClaimCard });
    // Ended fixture grants are revoked in their own transaction each run.
    expect(atomic).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('\"grantsEnded\":1')
    );
    spy.mockRestore();
    log.mockRestore();
  });

  it('logs, files a repair and rethrows when a run fails', async () => {
    const cleanup = await import('./dogfood-tmp-cleanup');
    const spy = vi
      .spyOn(cleanup, 'runDogfoodTmpCleanup')
      .mockRejectedValue(new Error('db down'));
    const errors = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    const graphql = vi
      .fn()
      .mockResolvedValueOnce({ issues: { nodes: [] } })
      .mockResolvedValueOnce({
        issueLabels: { nodes: [{ id: 'lab', name: 'repair' }] },
      })
      .mockResolvedValueOnce({ issueCreate: { success: true } });
    await expect(
      runScheduledTestAccountCleanup({
        db: { atomic: vi.fn() },
        graphql,
        afterRemoval: vi.fn(),
        closeClaimCard: vi.fn(),
        now: new Date('2026-11-20T07:00:00Z'),
      })
    ).rejects.toThrow('db down');
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('[test-account-cleanup] failed')
    );
    expect(JSON.stringify(errors.mock.calls)).not.toContain('db down');
    expect(graphql).toHaveBeenCalledTimes(3);
    spy.mockRestore();
    errors.mockRestore();
  });
});

describe('fileTestAccountCleanupRepair', () => {
  const at = new Date('2026-11-20T07:00:00Z');

  it('opens one labeled issue when none is open', async () => {
    const graphql = vi
      .fn()
      .mockResolvedValueOnce({ issues: { nodes: [] } })
      .mockResolvedValueOnce({
        issueLabels: { nodes: [{ id: 'lab', name: 'repair' }] },
      })
      .mockResolvedValueOnce({ issueCreate: { success: true } });
    expect(
      await fileTestAccountCleanupRepair(graphql, { at, cause: 'x' })
    ).toBe('filed');
    expect(graphql.mock.calls[2]![1]).toMatchObject({
      title: expect.stringContaining(TEST_ACCOUNT_CLEANUP_REPAIR_FINGERPRINT),
      labelIds: ['lab'],
    });
  });

  it('comments on the open issue instead of opening another', async () => {
    const graphql = vi
      .fn()
      .mockResolvedValueOnce({
        issues: {
          nodes: [
            {
              id: 'iss',
              title: `${TEST_ACCOUNT_CLEANUP_REPAIR_FINGERPRINT} Test-account cleanup is failing`,
              state: { type: 'started' },
            },
          ],
        },
      })
      .mockResolvedValueOnce({ commentCreate: { success: true } });
    await fileTestAccountCleanupRepair(graphql, { at, cause: 'again' });
    expect(graphql).toHaveBeenCalledTimes(2);
    expect(graphql.mock.calls[1]![0]).toContain('commentCreate');
    expect(graphql.mock.calls[1]![1]).toMatchObject({ id: 'iss' });
  });

  it('logs when filing itself fails, never silent', async () => {
    const errors = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    const graphql = vi.fn().mockRejectedValue(new Error('linear down'));
    expect(
      await fileTestAccountCleanupRepair(graphql, { at, cause: 'x' })
    ).toBe('failed');
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('[test-account-cleanup] repair unfiled')
    );
    expect(JSON.stringify(errors.mock.calls)).not.toContain('db down');
    errors.mockRestore();
  });
});
