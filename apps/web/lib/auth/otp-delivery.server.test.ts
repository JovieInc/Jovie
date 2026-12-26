// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  beginOtpDelivery,
  reconcileOtpDelivery,
  recordOtpReport,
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
    'create table test_account_leases(owner text, purpose text, created_at timestamp, released_at timestamp); create table webhook_events(id uuid primary key default gen_random_uuid(), provider text, event_type text, event_id text, payload jsonb, processed boolean, processed_at timestamp, error text, created_at timestamp default now(), unique(provider,event_id))'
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

it('rejects malformed ledger payloads before reconciling alerts', async () => {
  await client.exec(
    "insert into webhook_events(provider,event_id,payload) values ('auth-otp','invalid','{}')"
  );
  await expect(reconcileOtpDelivery()).rejects.toThrow(
    'Invalid OTP delivery record'
  );
  expect(graphql).not.toHaveBeenCalled();
});
