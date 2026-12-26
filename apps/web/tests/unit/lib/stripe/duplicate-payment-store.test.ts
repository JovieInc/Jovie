import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  pendingReviews,
  queueReview,
  resolveReview,
} from '@/lib/stripe/duplicate-payment-store';

const client = await PGlite.create();
const db = drizzle(client);
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (fn: (tx: unknown) => Promise<unknown>) =>
    db.transaction(fn),
}));
beforeAll(async () => {
  await client.exec(
    "CREATE TABLE ovie_operating_kv (key text primary key, value jsonb NOT NULL, updated_at timestamptz DEFAULT now()); INSERT INTO ovie_operating_kv(key,value) VALUES ('unrelated','{}')"
  );
});
afterAll(async () => {
  await client.close();
});
it('retains one pending review across retries and resolves only that subscription', async () => {
  const review = {
    keptSubscriptionId: 'sub_one',
    canceledSubscriptionId: 'sub_two',
  };
  await queueReview(review);
  await queueReview(review);
  expect(await pendingReviews()).toEqual([review]);
  await resolveReview('sub_two');
  expect(await pendingReviews()).toEqual([]);
  expect(
    (await client.query('SELECT key FROM ovie_operating_kv')).rows
  ).toEqual([{ key: 'unrelated' }]);
});
