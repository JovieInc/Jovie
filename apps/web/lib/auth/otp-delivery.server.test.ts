// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { captureCriticalError } from '@/lib/error-tracking';
import {
  beginOtpDelivery,
  reconcileOtpDelivery,
  recordOtpReport,
  recordSendFailure,
} from './otp-delivery.server';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client/server', () => ({
  createWebLinearClient: () => ({ graphql }),
}));
const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (operation: (tx: unknown) => Promise<unknown>) =>
    (holder.db as ReturnType<typeof drizzle>).transaction(operation),
}));
vi.mock('@/lib/env-server', () => ({
  env: {
    VERCEL_ENV: 'production',
    AUTH_OTP_DELIVERY_ENABLED: 'true',
    LINEAR_API_KEY: 'fixture',
  },
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(async () => undefined),
}));

let client: PGlite;
beforeAll(async () => {
  client = new PGlite();
  holder.db = drizzle(client);
  await client.exec(
    'create table users(id uuid primary key, email text, deleted_at timestamp); create table test_account_leases(owner text, purpose text, created_at timestamp, released_at timestamp); create table webhook_events(id uuid primary key default gen_random_uuid(), provider text, event_type text, event_id text, payload jsonb, processed boolean, processed_at timestamp, error text, created_at timestamp default now(), unique(provider,event_id))'
  );
}, 120_000);
afterAll(async () => client?.close());

it('matches signed tags out of order, opens once for dropped reports and closes on a later timely delivery', async () => {
  const actions: string[] = [];
  let state: string | undefined;
  const states = [
    { type: 'unstarted', id: 'todo' },
    { type: 'completed', id: 'done' },
  ];
  graphql.mockImplementation(
    async (query: string, variables: { input: { stateId: string } }) => {
      if (query.includes('query OtpRepair'))
        return {
          issues: { nodes: state ? [{ state: { type: state } }] : [] },
          team: { states: { nodes: states } },
        };
      actions.push(query.includes('issueCreate') ? 'create' : 'update');
      state = states.find(s => s.id === variables.input.stateId)?.type;
      return { change: { success: true } };
    }
  );
  try {
    const now = Date.now();
    const dropped = await beginOtpDelivery(now - 180000);
    await reconcileOtpDelivery();
    await reconcileOtpDelivery();
    expect(actions).toEqual(['create']);
    const requestId = await beginOtpDelivery(now - 5000);
    const report = { requestId, at: now - 2000, messageId: 'fixture' };
    await recordOtpReport('email.delivery_delayed', report, now);
    expect(await reconcileOtpDelivery()).toMatchObject({ repair: 'open' });
    await recordOtpReport('email.delivered', report, now);
    await recordOtpReport('email.delivered', report, now + 180000);
    await recordOtpReport(
      'email.bounced',
      { ...report, requestId: dropped },
      now
    );
    expect(await reconcileOtpDelivery()).toMatchObject({
      failed: 1,
      bounced: 1,
      delayed: 1,
      delivered: 1,
      maxDeliveryMs: 3000,
      repair: 'closed',
    });
    expect(actions).toEqual(['create', 'update']);
    // A proof that never reached verified session creation must reopen the
    // same repair even though real delivery is healthy.
    await client.exec(
      "insert into test_account_leases values ('inbox-delivery','walk',now()-interval '6 minutes',null)"
    );
    expect(await reconcileOtpDelivery()).toMatchObject({
      repair: 'open',
      proof: 'failed',
    });
    await reconcileOtpDelivery();
    expect(actions).toEqual(['create', 'update', 'update']);
    await client.exec(
      "insert into test_account_leases values ('inbox-delivery','walk',now()-interval '1 minute',now())"
    );
    expect(await reconcileOtpDelivery()).toMatchObject({
      repair: 'closed',
      proof: 'delivered',
    });
    expect(actions).toEqual(['create', 'update', 'update', 'update']);
  } finally {
    graphql.mockReset();
  }
});

it('alerts once per stuck sign-in using only the app account ID and allows a later incident', async () => {
  const accountId = 'd57d7a50-bebc-4d40-9aff-4a14366efb40';
  const email = 'otp-account@example.test';
  await client.query('insert into users(id, email) values ($1, $2)', [
    accountId,
    email,
  ]);
  graphql.mockImplementation(async (query: string) =>
    query.includes('query OtpRepair')
      ? {
          issues: { nodes: [{ state: { type: 'unstarted' } }] },
          team: { states: { nodes: [{ type: 'completed', id: 'done' }] } },
        }
      : { change: { success: true } }
  );
  const alert = vi.mocked(captureCriticalError);
  alert.mockClear();
  try {
    const now = Date.now();
    const dropped = await beginOtpDelivery(now - 180_000, email);
    const [record] = (
      await client.query<{ payload: Record<string, unknown> }>(
        'select payload from webhook_events where event_id = $1',
        [dropped]
      )
    ).rows;
    expect(record.payload).toEqual({
      requestId: dropped,
      requestedAt: now - 180_000,
      accountId,
    });

    await Promise.all([reconcileOtpDelivery(), reconcileOtpDelivery()]);
    const failed = await beginOtpDelivery(now - 5000, email);
    await recordSendFailure(failed);
    await reconcileOtpDelivery();
    expect(alert).toHaveBeenCalledExactlyOnceWith(
      'Sign-in code delivery is stuck',
      expect.any(Error),
      { accountId }
    );

    const recovered = await beginOtpDelivery(now - 2000, email);
    await recordOtpReport(
      'email.delivered',
      {
        requestId: recovered,
        at: now - 1000,
        messageId: 'fixture-delivered',
      },
      now
    );
    await reconcileOtpDelivery();
    expect(alert).toHaveBeenCalledTimes(1);

    const delayed = await beginOtpDelivery(now, email);
    await recordOtpReport(
      'email.delivery_delayed',
      {
        requestId: delayed,
        at: now + 1,
        messageId: 'fixture-delayed',
      },
      now + 2
    );
    await reconcileOtpDelivery();
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenLastCalledWith(
      'Sign-in code delivery is stuck',
      expect.any(Error),
      { accountId }
    );
  } finally {
    graphql.mockReset();
  }
});

it('rejects malformed ledger payloads before reconciling alerts', async () => {
  await client.exec(
    "insert into webhook_events(provider,event_id,payload) values ('auth-otp','invalid','{}')"
  );
  await expect(reconcileOtpDelivery()).rejects.toThrow(
    'Invalid OTP delivery record'
  );
  expect(graphql).not.toHaveBeenCalled();
});
