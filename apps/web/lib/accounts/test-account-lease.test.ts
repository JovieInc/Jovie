// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import {
  cleanupDb,
  database,
  hoursAfter,
  isGone,
  lease,
  leaseRow,
  seedAccount,
  sweep,
  t0,
} from '@/tests/helpers/test-account-lease-db';
import { runDogfoodTmpCleanup } from './dogfood-tmp-cleanup';
import {
  createTestAccountLease,
  hashReleaseToken,
  releaseTestAccountLease,
  TEST_ACCOUNT_LEASE_MAX_OPEN,
} from './test-account-lease';

/**
 * Proof tests for Tim's rule (2026-11-28): agents never delete production
 * data. Only the tested cleanup job deletes, and only accounts that a lease
 * made and whose lease has expired. Real PostgreSQL with the production
 * migrations; no production database.
 */

describe('createTestAccountLease', () => {
  it('mints its own prodcert address and stores only the token hash', async () => {
    const result = await lease();
    expect(result.email).toMatch(
      /^browse-ready\+synthetic-prodcert-l[0-9a-f]{20}@jov\.ie$/u
    );
    expect(result.expiresAt).toBe(hoursAfter(24).toISOString());
    const [row] = await database
      .select()
      .from(testAccountLeases)
      .where(undefined);
    expect(row!.owner).toBe('summer');
    expect(row!.releaseTokenHash).toBe(hashReleaseToken(result.releaseToken));
    expect(JSON.stringify(row)).not.toContain(result.releaseToken);
  });

  it('rejects bad input and a ttl past seven days', async () => {
    const bad = [
      { owner: 'Summer!', runId: 'r' },
      { owner: 'summer', runId: 'has space' },
      { owner: 'summer', runId: 'r', ttlHours: 0 },
      { owner: 'summer', runId: 'r', ttlHours: 169 },
      { owner: 'summer', runId: 'r', purpose: 'delete' as never },
    ];
    for (const input of bad) {
      expect(await createTestAccountLease(database as never, input)).toEqual({
        ok: false,
        reason: 'invalid_input',
      });
    }
  });

  it('caps open leases so a runaway loop cannot mint accounts without end', async () => {
    const rows = Array.from(
      { length: TEST_ACCOUNT_LEASE_MAX_OPEN },
      (_, i) => ({
        email: `cap-${i}@example.test`,
        owner: 'summer',
        runId: `r${i}`,
        purpose: 'walk' as const,
        releaseTokenHash: 'x',
        createdAt: t0,
        expiresAt: hoursAfter(1),
      })
    );
    await database.insert(testAccountLeases).values(rows);
    expect(
      await createTestAccountLease(database as never, {
        owner: 'summer',
        runId: 'one-more',
        now: t0,
      })
    ).toEqual({ ok: false, reason: 'too_many_open_leases' });
  });
});

describe('releaseTestAccountLease', () => {
  it('moves the expiry to now with the right token, and deletes nothing', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const released = await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(2),
    });
    expect(released).toEqual({
      ok: true,
      leaseId: leased.leaseId,
      expiresAt: hoursAfter(2).toISOString(),
    });
    expect(await isGone(userId)).toBe(false);
    const row = await leaseRow(leased.leaseId);
    expect(row.released_at).not.toBeNull();
    expect(row.closed_at).toBeNull();
  });

  it('is not_found for a wrong token, an unknown id, or a second release', async () => {
    const leased = await lease(24);
    const other = await lease(24);
    const wrong = await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: other.releaseToken,
      now: hoursAfter(1),
    });
    expect(wrong).toEqual({ ok: false, reason: 'not_found' });
    expect((await leaseRow(leased.leaseId)).released_at).toBeNull();
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: '00000000-0000-4000-8000-000000000000',
        releaseToken: leased.releaseToken,
      })
    ).toEqual({ ok: false, reason: 'not_found' });
    await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(1),
    });
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: leased.leaseId,
        releaseToken: leased.releaseToken,
        now: hoursAfter(2),
      })
    ).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('the leased cleanup job (proof tests)', () => {
  it('removes a leased account once its lease expires, and closes the lease', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await sweep(hoursAfter(25));
    expect(report).toMatchObject({ matched: 1, removed: 1, leasesClosed: 1 });
    expect(await isGone(userId)).toBe(true);
    expect(await leaseRow(leased.leaseId)).toMatchObject({
      closed_reason: 'removed',
    });
  });

  it('removes a released account on the next run', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    await releaseTestAccountLease(database as never, {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
      now: hoursAfter(2),
    });
    expect((await sweep(hoursAfter(3))).removed).toBe(1);
    expect(await isGone(userId)).toBe(true);
  });

  it('never removes an account whose lease has not expired', async () => {
    const leased = await lease(24);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await sweep(hoursAfter(23));
    expect(report).toMatchObject({ matched: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('never removes an untagged test account (prodcert address, no lease)', async () => {
    const userId = await seedAccount(
      'browse-ready+synthetic-prodcert-untagged1@jov.ie',
      { createdAt: hoursAfter(-24 * 30) }
    );
    const report = await sweep(hoursAfter(24 * 30));
    expect(report).toMatchObject({ candidates: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes a real customer account, even with a forged lease row for its address', async () => {
    const customer = 'fan@example.com';
    const userId = await seedAccount(customer, {
      createdAt: hoursAfter(1),
      accountClass: null,
    });
    await database.insert(testAccountLeases).values({
      email: customer,
      owner: 'summer',
      runId: 'forged',
      purpose: 'walk',
      releaseTokenHash: 'x',
      createdAt: t0,
      expiresAt: hoursAfter(2),
    });
    const report = await sweep(hoursAfter(48));
    expect(report).toMatchObject({ candidates: 0, removed: 0 });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes a customer whose address looks like a test address but carries no class', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
      accountClass: null,
    });
    expect((await sweep(hoursAfter(2))).removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes an account that existed before its lease', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(-1),
    });
    expect((await sweep(hoursAfter(2))).removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });

  it('skips a leased account with a subscription and keeps its lease open', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
      subscriptionId: 'sub_live_1',
    });
    const report = await sweep(hoursAfter(2));
    expect(report).toMatchObject({ skippedBilling: 1, removed: 0 });
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('closes an expired lease that never became an account as unused', async () => {
    const leased = await lease(1);
    // An unrelated live account must not make the lease look used.
    await seedAccount('someone@example.com', {
      createdAt: hoursAfter(-5),
      accountClass: null,
    });
    const report = await sweep(hoursAfter(2));
    expect(report).toMatchObject({ removed: 0, leasesClosed: 1 });
    expect(await leaseRow(leased.leaseId)).toMatchObject({
      closed_reason: 'unused',
    });
  });

  it('dry run and inventory write nothing and name the rule', async () => {
    const leased = await lease(1);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: false,
      family: 'leased',
      now: hoursAfter(2),
      inventory: true,
    });
    expect(report.mode).toBe('dry-run');
    expect(report.inventory).toEqual([
      {
        ref: expect.stringMatching(/^run-l[0-9a-f]{20}$/u),
        createdAt: hoursAfter(0.5).toISOString(),
        rule: expect.stringContaining('lease'),
      },
    ]);
    expect(await isGone(userId)).toBe(false);
    expect((await leaseRow(leased.leaseId)).closed_at).toBeNull();
  });

  it('the legacy prodcert-run sweep never touches a leased account', async () => {
    const leased = await lease(24 * 7);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(1),
    });
    const report = await runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'prodcert-run',
      now: hoursAfter(24 * 5),
    });
    expect(report.removed).toBe(0);
    expect(await isGone(userId)).toBe(false);
  });
});
