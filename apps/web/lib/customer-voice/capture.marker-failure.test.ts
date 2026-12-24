// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const database = vi.hoisted(() => ({
  open: null as PGlite | null,
  updates: 0,
}));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  database.open = new PGlite();
  const real = drizzle(database.open);
  return {
    db: {
      select: (...args: never[]) => real.select(...args),
      update(table: never) {
        const builder = real.update(table);
        return {
          set(values: never) {
            const next = builder.set(values);
            return {
              where(condition: never) {
                database.updates += 1;
                if (database.updates === 2) {
                  throw new Error('marker-write-failed');
                }
                return next.where(condition);
              },
            };
          },
        };
      },
    },
  };
});
vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { captureError } from '@/lib/error-tracking';
import { fetchSummerShadow } from '@/lib/ovie/summer-shadow-client';
import { captureCustomerVoice } from './capture.server';
import { listHandoffCandidates } from './handoff-retry.server';

const id = '00000000-0000-4000-8000-000000000097';
const capturedAt = '2026-12-22T17:00:00.000Z';
const listedAt = new Date('2026-12-22T18:00:00.000Z');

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
  await database.open!.query(
    `insert into feedback_items (id, source, message, context, updated_at)
     values ($1, 'dashboard', 'saved before the handoff', '{}'::jsonb, $2)`,
    [id, capturedAt]
  );
});

afterAll(async () => {
  await database.open?.close();
});

it('keeps a row eligible when the marker write fails and Summer returns 500', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  database.updates = 0;
  vi.mocked(fetchSummerShadow).mockResolvedValue(
    new Response(JSON.stringify({ error: 'unavailable' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    })
  );

  await expect(
    captureCustomerVoice({
      channel: 'feedback',
      text: 'The handoff marker did not save.',
      feedbackItemId: id,
      receivedAt: new Date(capturedAt),
    })
  ).resolves.toBeNull();

  expect(database.updates).toBe(3);
  expect(fetchSummerShadow).toHaveBeenCalledOnce();
  expect(captureError).toHaveBeenCalledWith(
    'Customer voice handoff marker failed',
    expect.any(Error),
    { id }
  );
  const listed = await listHandoffCandidates(listedAt);
  expect(listed.map(row => row.id)).toEqual([id]);
  expect(listed[0]?.customerVoice.handoffEligible).toBe(true);
  expect(listed[0]?.customerVoice.retry?.attempts).toBe(1);
  expect(listed[0]?.customerVoice.retry?.acceptedStatus).toBeUndefined();
  vi.unstubAllEnvs();
});
