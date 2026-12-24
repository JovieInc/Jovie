// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  buildClaimVerificationRequest,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { baUsers } from '@/lib/db/schema/better-auth';
import { emailSuppressions } from '@/lib/db/schema/suppression';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import { waitlistEntries } from '@/lib/db/schema/waitlist';
import { hashEmail } from '@/lib/notifications/suppression';
import { insertSignupWaitlistEntry } from '@/lib/waitlist/signup-entry';
import {
  cleanupDb,
  client,
  database,
  hoursAfter,
  isGone,
  seedAccount,
  sweep,
  t0,
} from '@/tests/helpers/test-account-lease-db';
import { runDogfoodTmpCleanup } from './dogfood-tmp-cleanup';
import { inboxLeasePool } from './inbox-lease-pool';
import { type LeasedClaimCard } from './leased-claim-cards';
import {
  createTestAccountLease,
  releaseTestAccountLease,
} from './test-account-lease';

describe('canary inbox addresses', () => {
  const inboxMailboxBase =
    'signup+jovie-prod-waitlist-canary@canary.example.test';
  const pool = inboxLeasePool(inboxMailboxBase);

  const leaseInbox = (now: Date, ttlHours = 1) =>
    createTestAccountLease(database as never, {
      owner: 'prodcert',
      runId: 'inbox-run',
      ttlHours,
      inboxMailboxBase,
      now,
    });

  async function leaseInboxOk(now: Date, ttlHours = 1) {
    const result = await leaseInbox(now, ttlHours);
    if (!result.ok) throw new Error(result.reason);
    return result;
  }

  const sweepInbox = (
    now: Date,
    closeClaimCard?: (card: LeasedClaimCard) => Promise<void>
  ) =>
    runDogfoodTmpCleanup(cleanupDb(), {
      apply: true,
      family: 'leased',
      now,
      inboxMailboxBase,
      closeClaimCard,
    });

  const waitlisted = async () =>
    (
      await database
        .select({ email: waitlistEntries.emailNormalized })
        .from(waitlistEntries)
    ).map(row => row.email);

  it('leases distinct addresses from the fixed pool, then refuses', async () => {
    expect(pool[0]).toBe('signup+synthetic-canary-pool001@canary.example.test');
    const leased = new Set<string>();
    for (const _ of pool) leased.add((await leaseInboxOk(t0)).email);
    expect([...leased].sort()).toEqual([...pool].sort());
    expect(await leaseInbox(t0)).toEqual({
      ok: false,
      reason: 'no_free_inbox_address',
    });
  });

  it('refuses a lease too short to outlast the delivery walk', async () => {
    expect(await leaseInbox(new Date(), 0.9)).toEqual({
      ok: false,
      reason: 'invalid_input',
    });
    expect((await leaseInbox(new Date(), 1)).ok).toBe(true);
  });

  it('refuses when no canary mailbox is configured', async () => {
    expect(
      await createTestAccountLease(database as never, {
        owner: 'prodcert',
        runId: 'inbox-run',
        inboxMailboxBase: '',
        now: t0,
      })
    ).toEqual({ ok: false, reason: 'no_free_inbox_address' });
  });

  it('removes the leased account, then the next run is a stranger again', async () => {
    const first = await leaseInboxOk(t0);
    const userId = await seedAccount(first.email, {
      createdAt: hoursAfter(0.5),
    });
    await insertSignupWaitlistEntry(database as never, first.email, t0);
    await insertSignupWaitlistEntry(database as never, 'fan@example.com', t0);

    expect((await leaseInboxOk(hoursAfter(0.6), 24)).email).toBe(pool[1]);
    expect(await sweepInbox(hoursAfter(2))).toMatchObject({
      removed: 1,
      leasesClosed: 1,
      sample: ['pool001'],
    });
    expect(await isGone(userId)).toBe(true);
    expect(await waitlisted()).toEqual(['fan@example.com']);

    const again = await leaseInboxOk(hoursAfter(3));
    expect(again.email).toBe(first.email);
    expect(again.leaseId).not.toBe(first.leaseId);
    expect(
      await releaseTestAccountLease(database as never, {
        leaseId: first.leaseId,
        releaseToken: first.releaseToken,
        now: hoursAfter(3.1),
      })
    ).toEqual({ ok: false, reason: 'not_found' });
    const second = await seedAccount(again.email, {
      createdAt: hoursAfter(3.2),
    });
    expect((await sweepInbox(hoursAfter(3.5))).removed).toBe(0);
    expect(await isGone(second)).toBe(false);
  });

  it.each([
    ['account', () => seedAccount(pool[0]!, { createdAt: t0 })],
    [
      'sign-in identity',
      () =>
        database.insert(baUsers).values({
          id: 'ba-leftover',
          name: 'Walk',
          email: pool[0]!,
          emailVerified: true,
        }),
    ],
    [
      'waitlist entry',
      () => insertSignupWaitlistEntry(database as never, pool[0]!, t0),
    ],
    [
      'bounce suppression',
      () =>
        database.insert(emailSuppressions).values({
          emailHash: hashEmail(pool[0]!),
          reason: 'hard_bounce',
          source: 'webhook',
        }),
    ],
  ])('never leases an address with a leftover %s', async (_, leave) => {
    await leave();
    expect((await leaseInboxOk(t0)).email).toBe(pool[1]);
  });

  const identities = async () =>
    (
      await database
        .select({ id: baUsers.id })
        .from(baUsers)
        .orderBy(baUsers.id)
    ).map(row => row.id);

  const addIdentity = (id: string, email: string, createdAt: Date) =>
    database
      .insert(baUsers)
      .values({ id, name: 'Walk', email, emailVerified: true, createdAt });

  it('frees the address of a sign-up that never got its app user', async () => {
    const leased = await leaseInboxOk(t0);
    await addIdentity('ba-half', leased.email, hoursAfter(0.5));
    await addIdentity('ba-stranger', 'fan@example.com', hoursAfter(0.5));
    await addIdentity('ba-other-pool', pool[1] ?? '', hoursAfter(0.5));

    await sweepInbox(hoursAfter(0.9));
    expect(await identities()).toEqual([
      'ba-half',
      'ba-other-pool',
      'ba-stranger',
    ]);

    expect(await sweepInbox(hoursAfter(2))).toMatchObject({
      removed: 0,
      leasesClosed: 1,
    });
    expect(await identities()).toEqual(['ba-other-pool', 'ba-stranger']);
    expect((await leaseInboxOk(hoursAfter(3))).email).toBe(leased.email);
  });

  it('keeps a pool identity that is older than its lease', async () => {
    const leased = await leaseInboxOk(t0);
    await addIdentity('ba-older', leased.email, hoursAfter(-1));
    await sweepInbox(hoursAfter(2));
    expect(await identities()).toEqual(['ba-older']);
  });

  it('keeps a pool identity that belongs to an app user under another address', async () => {
    const leased = await leaseInboxOk(t0);
    await addIdentity('ba-linked', leased.email, hoursAfter(0.5));
    const userId = await seedAccount('fan@example.com', {
      createdAt: hoursAfter(0.5),
    });
    await client.query(
      'update users set better_auth_user_id = $2 where id = $1',
      [userId, 'ba-linked']
    );
    await sweepInbox(hoursAfter(2));
    expect(await identities()).toContain('ba-linked');
    expect(await isGone(userId)).toBe(false);
  });

  it('refuses new leases while cleanup keeps failing, and recovers after it', async () => {
    for (const _ of pool) {
      const leased = await leaseInboxOk(t0);
      const userId = await seedAccount(leased.email, {
        createdAt: hoursAfter(0.5),
      });
      expect(await isGone(userId)).toBe(false);
    }
    await expect(
      runDogfoodTmpCleanup(
        {
          atomic: fn =>
            database.transaction(async tx => {
              await fn(tx as never);
              throw new Error('connection lost');
            }),
        },
        { apply: true, family: 'leased', now: hoursAfter(2), inboxMailboxBase }
      )
    ).rejects.toThrow('connection lost');
    expect(await leaseInbox(hoursAfter(3))).toEqual({
      ok: false,
      reason: 'no_free_inbox_address',
    });
    expect((await sweepInbox(hoursAfter(8))).removed).toBe(pool.length);
    expect((await leaseInbox(hoursAfter(9))).ok).toBe(true);
  });

  it('closes the claim card first and keeps the account when it does not close', async () => {
    const leased = await leaseInboxOk(t0);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    await client.query(
      'update creator_profiles set settings = $2 where user_id = $1',
      [
        userId,
        JSON.stringify(
          withClaimVerification(
            {},
            buildClaimVerificationRequest({
              spotifyArtistId: '4gzpq5DPGxSnKTe4SA8HAU',
              artistName: 'Test Artist',
              reach: 1200,
              paid: false,
              proofOnly: true,
              now: hoursAfter(0.6),
            })
          )
        ),
      ]
    );
    expect(
      await sweepInbox(hoursAfter(2), async () => {
        throw new Error('store down');
      })
    ).toMatchObject({ removed: 0, skippedOpenClaimCard: 1 });
    expect(await isGone(userId)).toBe(false);

    const goneWhenClosed: boolean[] = [];
    expect(
      await sweepInbox(hoursAfter(3), async () => {
        goneWhenClosed.push(await isGone(userId));
      })
    ).toMatchObject({ removed: 1, skippedOpenClaimCard: 0 });
    expect(goneWhenClosed).toEqual([false]);
    expect(await isGone(userId)).toBe(true);
  });

  it('matches no canary address when the mailbox setting is missing', async () => {
    const leased = await leaseInboxOk(t0);
    const userId = await seedAccount(leased.email, {
      createdAt: hoursAfter(0.5),
    });
    expect(await sweep(hoursAfter(2))).toMatchObject({
      candidates: 0,
      removed: 0,
      leasesClosed: 0,
    });
    expect(await isGone(userId)).toBe(false);
  });

  it('never removes anything on the mailbox domain outside the pool', async () => {
    const others = [
      'signup@canary.example.test',
      inboxMailboxBase,
      'signup+synthetic-canary-pool003@canary.example.test',
      'signup+synthetic-canary-pool001@example.test',
      'someone@example.test',
    ];
    const ids: string[] = [];
    for (const email of others) {
      ids.push(await seedAccount(email, { createdAt: hoursAfter(0.5) }));
      await insertSignupWaitlistEntry(database as never, email, t0);
      await database.insert(testAccountLeases).values({
        email,
        owner: 'summer',
        runId: 'forged',
        purpose: 'walk',
        releaseTokenHash: 'x',
        createdAt: t0,
        expiresAt: hoursAfter(1),
      });
    }
    expect(await sweepInbox(hoursAfter(48))).toMatchObject({
      candidates: 0,
      removed: 0,
    });
    for (const id of ids) expect(await isGone(id)).toBe(false);
    expect((await waitlisted()).sort()).toEqual([...others].sort());
  });

  it('keeps a pool account with no lease', async () => {
    const id = await seedAccount(pool[0]!, { createdAt: hoursAfter(-9) });
    expect((await sweepInbox(hoursAfter(48))).removed).toBe(0);
    expect(await isGone(id)).toBe(false);
  });

  it.each([
    ['unclassed', { createdAt: hoursAfter(0.5), accountClass: null }],
    ['older than the lease', { createdAt: hoursAfter(-1) }],
    ['paying', { createdAt: hoursAfter(0.5), subscriptionId: 'sub_live_2' }],
  ])('keeps a leased pool account that is %s', async (_, account) => {
    const leased = await leaseInboxOk(t0);
    const id = await seedAccount(leased.email, account);
    expect((await sweepInbox(hoursAfter(48))).removed).toBe(0);
    expect(await isGone(id)).toBe(false);
  });
});
