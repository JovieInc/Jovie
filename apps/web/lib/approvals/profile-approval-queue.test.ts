// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { POST as decideFromDashboard } from '@/app/api/dashboard/approvals/[id]/route';
import type { DbOrTransaction } from '@/lib/db';
import {
  decideNativeProfileApproval,
  decideQueuedProfileApproval,
} from './profile-approval-decision.server';
import { profileApprovalProducer } from './profile-approval-producer.server';
import { actionEvent, approvalQueueKey, createApprovalQueue } from './queue';
import { dbApprovalQueueStore } from './queue-store.server';

const harness = vi.hoisted(() => ({
  database: null as ReturnType<typeof drizzle> | null,
}));

vi.mock('@/lib/db', () => ({
  get db() {
    return harness.database;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (
    operation: (tx: DbOrTransaction) => Promise<unknown>
  ) =>
    harness.database?.transaction(tx =>
      operation(tx as unknown as DbOrTransaction)
    ),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (
    operation: (tx: DbOrTransaction, actorUserId: string) => Promise<unknown>
  ) =>
    harness.database?.transaction(tx =>
      operation(tx as unknown as DbOrTransaction, OWNER)
    ),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureWarning: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = '00000000-0000-4000-8000-000000000001';
const MEMBER = '00000000-0000-4000-8000-000000000002';
const PROFILE = '00000000-0000-4000-8000-000000000003';
const REQUEST = '00000000-0000-4000-8000-000000000004';
const identity = { workspace: 'customer', recipientUserId: OWNER } as const;
const client = new PGlite();
const database = drizzle(client);
harness.database = database;
const queue = createApprovalQueue({
  store: dbApprovalQueueStore,
  producers: [profileApprovalProducer],
});

beforeAll(async () => {
  await client.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE creator_profiles (id uuid PRIMARY KEY, user_id uuid);
    CREATE TYPE profile_claim_role AS ENUM ('owner', 'manager', 'viewer');
    CREATE TABLE user_profile_claims (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL,
      creator_profile_id uuid NOT NULL,
      role profile_claim_role NOT NULL
    );
  `);
  for (const file of [
    '0122_milky_dorian_gray.sql',
    '0192_approval_queue.sql',
    '0202_approval_item_standards.sql',
    '0210_approval_refill_leases.sql',
  ]) {
    await client.exec(readFileSync(`drizzle/migrations/${file}`, 'utf8'));
  }
}, 30_000);

afterAll(async () => client.close());

beforeEach(async () => {
  await client.exec(`
    TRUNCATE users, creator_profiles, user_profile_claims,
      profile_action_approvals, profile_approval_events,
      approval_queue_items, approval_queue_events, approval_refill_leases;
    INSERT INTO users VALUES ('${OWNER}'), ('${MEMBER}');
    INSERT INTO creator_profiles VALUES ('${PROFILE}', '${MEMBER}');
    INSERT INTO user_profile_claims (user_id, creator_profile_id, role)
      VALUES ('${OWNER}', '${PROFILE}', 'owner'), ('${MEMBER}', '${PROFILE}', 'manager');
    INSERT INTO profile_action_approvals
      (id, creator_profile_id, action, requested_by, expires_at, created_at, updated_at)
      VALUES ('${REQUEST}', '${PROFILE}', 'broadcast.send', '${MEMBER}',
        '2099-01-01', '2026-12-01', '2026-12-01');
  `);
});

describe('profile approvals with the production queue schema', () => {
  it('allows takeover only after expiry and rejects stale acknowledgement', async () => {
    const key = approvalQueueKey(identity);
    const first = { key, owner: crypto.randomUUID() };
    const second = { key, owner: crypto.randomUUID() };
    const now = '2026-12-06T12:00:00.000Z';
    const event = actionEvent(key, 'profile:fixture', null, 'reject');
    const store = dbApprovalQueueStore;
    await store.appendEvents([event]);
    expect(await store.claimRefill(first, now)).toEqual([event.id]);
    expect(await store.claimRefill(second, now)).toBeNull();
    await client.exec(
      "UPDATE approval_refill_leases SET expires_at = now() - interval '1 second'"
    );
    expect(await store.claimRefill(second, now)).toEqual([event.id]);
    await store.finishRefill(first, [event.id], now);
    expect(await store.claimRefill(first, now)).toBeNull();
    const outstanding = async () =>
      (
        await client.query(
          'SELECT id FROM approval_queue_events WHERE refilled_at IS NULL'
        )
      ).rows;
    expect(await outstanding()).toEqual([{ id: event.id }]);
    await store.finishRefill(second, [event.id], now);
    expect(await outstanding()).toEqual([]);
  });

  it('projects only to the claim owner and reconciles a revised request', async () => {
    expect(
      await queue.refill(
        { ...identity, recipientUserId: MEMBER },
        { force: true }
      )
    ).toMatchObject({ opened: 0, failedSources: [] });
    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 1,
    });
    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 0,
    });
    const [first] = await queue.listOpen(identity);
    if (!first) throw new Error('Expected a profile approval');
    expect(first).toMatchObject({ sourceRef: REQUEST, risk: 'outbound' });

    await client.exec(
      "UPDATE profile_action_approvals SET updated_at = '2026-12-02'"
    );
    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 1,
      closed: 1,
    });
    expect(await dbApprovalQueueStore.get(first.id)).toMatchObject({
      state: 'superseded',
    });
  });

  it.each(['web', 'app'] as const)(
    'records a %s decision once across both entry points',
    async via => {
      await queue.refill(identity, { force: true });
      const [item] = await queue.listOpen(identity);
      if (!item) throw new Error('Expected a profile approval');
      const web = { via: 'web' } as const;
      const decide = (origin: typeof web, actorUserId = OWNER) =>
        database.transaction(tx =>
          decideQueuedProfileApproval(tx as unknown as DbOrTransaction, {
            approvalId: REQUEST,
            actorUserId,
            decision: 'approve',
            origin,
          })
        );

      expect(await decide(web, MEMBER)).toEqual({
        ok: false,
        reason: 'forbidden',
      });

      const fromDashboard = () =>
        decideFromDashboard(
          new Request('https://jov.ie/api/dashboard/approvals/' + REQUEST, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ decision: 'approved' }),
          }),
          { params: Promise.resolve({ id: REQUEST }) }
        );
      const fromApp = () =>
        decideNativeProfileApproval({
          approvalId: REQUEST,
          actorUserId: OWNER,
          revision: item.revision,
          decision: 'approve',
        });
      if (via === 'web') {
        expect((await fromDashboard()).status).toBe(200);
        expect(await fromApp()).toEqual({ ok: false, reason: 'not_pending' });
      } else {
        expect(await fromApp()).toEqual({ ok: true });
        expect((await fromDashboard()).status).toBe(409);
      }
      expect(await dbApprovalQueueStore.get(item.id)).toMatchObject({
        state: 'decided',
        decision: 'approve',
        decidedVia: via,
      });
      expect(
        (await client.query('SELECT event FROM profile_approval_events')).rows
      ).toEqual([{ event: 'approved' }]);
      expect(
        (
          await client.query(
            "SELECT type FROM approval_queue_events WHERE type = 'approval.item.closed'"
          )
        ).rows
      ).toHaveLength(1);
    }
  );
});
