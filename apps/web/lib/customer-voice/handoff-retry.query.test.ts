// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const database = vi.hoisted(() => ({ open: null as PGlite | null }));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  database.open = new PGlite();
  return { db: drizzle(database.open) };
});
vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: vi.fn(),
}));

import {
  claimHandoff,
  commitHandoff,
  listHandoffCandidates,
} from './handoff-retry.server';

const now = new Date('2026-12-22T18:00:00.000Z');
const failedId = '00000000-0000-4000-8000-000000000099';
const missingRetryId = '00000000-0000-4000-8000-000000000098';

function voice(extra: Record<string, unknown>): string {
  return JSON.stringify({
    customerVoice: {
      handoffEligible: true,
      test: false,
      channel: 'chat',
      urgent: false,
      ...extra,
    },
  });
}

async function insert(
  id: string,
  updatedAt: string,
  context: string,
  message = 'row'
): Promise<void> {
  await database.open!.query(
    `insert into feedback_items (id, source, message, context, updated_at)
     values ($1, 'dashboard', $2, $3::jsonb, $4)`,
    [id, message, context, updatedAt]
  );
}

beforeAll(async () => {
  await database.open!.exec(`
    create table feedback_items (
      id uuid primary key,
      source text not null,
      message text not null,
      context jsonb not null,
      updated_at timestamp not null
    );
  `);
  for (let index = 0; index < 25; index += 1) {
    const id = `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
    await insert(
      id,
      '2026-12-20T12:00:00.000Z',
      voice({ retry: { acceptedStatus: 'pinged', alert: { attempts: 0 } } }),
      'accepted'
    );
  }
  for (let index = 0; index < 25; index += 1) {
    const id = `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
    await insert(
      id,
      '2026-12-21T12:00:00.000Z',
      voice({ test: true, retry: { alert: { attempts: 0 } } }),
      'test'
    );
  }
  for (let index = 0; index < 25; index += 1) {
    const id = `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
    await insert(
      id,
      '2026-12-21T18:00:00.000Z',
      voice({
        retry: { alert: { attempts: 1, sentAt: '2026-12-21T18:00:00.000Z' } },
      }),
      'alerted'
    );
  }
  await insert(
    failedId,
    '2026-12-22T17:00:00.000Z',
    voice({
      stages: { captured: '2026-12-22T17:00:00.000Z' },
      retry: {
        firstAttemptAt: '2026-12-22T17:00:00.000Z',
        pacificDay: '2026-12-22',
        attempts: 1,
        lastAttemptAt: '2026-12-22T17:00:00.000Z',
        requestBody: '{}',
        claim: null,
        alert: { attempts: 0 },
      },
    }),
    'failed'
  );
});

afterAll(async () => {
  await database.open?.close();
});

it('picks a newer failed handoff after excluded rows fill the old limit', async () => {
  const listed = await listHandoffCandidates(now);
  expect(listed.map(row => row.id)).toEqual([failedId]);
});

it('stores a claim when the retry parent is missing', async () => {
  await insert(
    missingRetryId,
    '2026-12-22T16:00:00.000Z',
    voice({}),
    'missing retry'
  );
  const claimed = await claimHandoff(
    missingRetryId,
    {
      token: 'claim-missing-retry',
      purpose: 'report',
      claimedAt: now.toISOString(),
    },
    now
  );
  expect(claimed?.id).toBe(missingRetryId);
  const stored = await database.open!.query<{
    context: {
      customerVoice?: { retry?: { claim?: { token?: string } } };
    };
  }>('select context from feedback_items where id = $1', [missingRetryId]);
  expect(stored.rows[0]?.context.customerVoice?.retry?.claim?.token).toBe(
    'claim-missing-retry'
  );
});

it('writes resend acceptance beside retry, the same way the first send does', async () => {
  const acceptedId = '00000000-0000-4000-8000-000000000097';
  await insert(
    acceptedId,
    '2026-12-22T17:30:00.000Z',
    voice({
      stages: { captured: '2026-12-22T17:30:00.000Z' },
      retry: {
        firstAttemptAt: '2026-12-22T17:30:00.000Z',
        pacificDay: '2026-12-22',
        attempts: 1,
        lastAttemptAt: '2026-12-22T17:30:00.000Z',
        requestBody: '{}',
        claim: null,
        alert: { attempts: 0 },
      },
    }),
    'accept'
  );
  const claimed = await claimHandoff(
    acceptedId,
    {
      token: 'claim-accept',
      purpose: 'resend',
      claimedAt: now.toISOString(),
    },
    now
  );
  expect(claimed?.customerVoice.retry?.claim?.token).toBe('claim-accept');
  const retry = claimed?.customerVoice.retry;
  if (!retry) throw new Error('missing retry');
  const wrote = await commitHandoff(
    acceptedId,
    'claim-accept',
    {
      ...retry,
      acceptedStatus: 'digested',
      acceptedAt: now.toISOString(),
      claim: null,
    },
    now,
    {
      code: 'summer-code',
      delivery: 'shadow',
      stages: {
        summer_accepted: now.toISOString(),
        digested: now.toISOString(),
      },
    }
  );
  expect(wrote).toBe(true);
  const stored = await database.open!.query<{
    context: {
      customerVoice?: {
        code?: string;
        delivery?: string;
        stages?: Record<string, string>;
      };
    };
  }>('select context from feedback_items where id = $1', [acceptedId]);
  expect(stored.rows[0]?.context.customerVoice).toMatchObject({
    code: 'summer-code',
    delivery: 'shadow',
    stages: {
      captured: '2026-12-22T17:30:00.000Z',
      summer_accepted: now.toISOString(),
      digested: now.toISOString(),
    },
  });
});
