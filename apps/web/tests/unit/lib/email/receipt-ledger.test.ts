import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { CLAIM_VERIFICATION_SCHEMA } from '@/lib/claim/claim-verification';
import {
  acceptedAt,
  claimReceipt,
  finishReceipt,
  receiptRecipient,
} from '@/lib/email/receipt-ledger';

const client = await PGlite.create();
const local = drizzle(client);
vi.mock('@/lib/db', () => ({
  get db() {
    return local;
  },
}));
beforeAll(async () => {
  await client.exec(`
 CREATE TABLE ingestion_jobs(id uuid primary key default gen_random_uuid(), job_type text, payload jsonb, status text,error text, attempts int,run_at timestamp,priority int,max_attempts int,next_run_at timestamp,dedup_key text,created_at timestamp default now(),updated_at timestamp);
 CREATE UNIQUE INDEX receipt_keys ON ingestion_jobs(dedup_key) WHERE dedup_key IS NOT NULL;
 CREATE TABLE notification_delivery_log(id uuid default gen_random_uuid(),channel text,notification_subscription_id uuid,recipient_hash text,status text,provider_message_id text,error_message text,metadata jsonb,created_at timestamp default now());
 CREATE TABLE users(id text,name text,email text,account_class text,active_profile_id text,stripe_customer_id text);
 CREATE TABLE creator_profiles(id text,user_id text,is_public boolean,settings jsonb);
 INSERT INTO users VALUES ('demo','Nora Vale','nora@example.test',null,'page','customer');
 INSERT INTO creator_profiles VALUES ('page','demo',false,'{}');
 `);
});
afterAll(async () => {
  await client.close();
});

it('serializes competing webhook and audit claims and records provider acceptance', async () => {
  const key = 'subscription-receipt:demo';
  const attempts = await Promise.all([claimReceipt(key), claimReceipt(key)]);
  expect(attempts.filter(Boolean)).toHaveLength(1);
  const id = attempts.find(Boolean);
  if (!id) throw Error('missing claim');
  expect(await claimReceipt(key, true)).toBeUndefined();
  const delivery = { invoiceId: 'demo', email: 'nora@example.test' };
  await finishReceipt(id, 'provider refused', delivery);
  expect(await acceptedAt('demo')).toBeUndefined();
  expect(await claimReceipt(key)).toBeUndefined();
  expect(await claimReceipt(key, true)).toBe(id);
  await finishReceipt(id, null, { ...delivery, messageId: 'accepted' });
  expect(await acceptedAt('demo')).toBeInstanceOf(Date);
  expect(await acceptedAt('other')).toBeUndefined();
  expect(await claimReceipt(key, true)).toBeUndefined();
  expect(await claimReceipt(key)).toBeUndefined();
});
it('allows only one retry on failure', async () => {
  const id = await claimReceipt('retry');
  if (!id) throw Error('missing claim');
  await finishReceipt(id, 'held');
  expect(await claimReceipt('retry', true)).toBe(id);
  await finishReceipt(id, 'held');
  expect(await claimReceipt('retry', true)).toBeUndefined();
});
it('requests confirmation only on an active private page blocked on proof', async () => {
  expect((await receiptRecipient('customer'))?.pending).toBe(false);
  const claimVerification = {
    schema: CLAIM_VERIFICATION_SCHEMA,
    spotifyArtistId: 'demo',
    requestedAt: '2026-12-27',
    reach: {},
    status: 'pending_verification',
    proofOnly: true,
  };
  for (const [isPublic, proofOnly, status, pending] of [
    [false, true, 'pending_verification', true],
    [true, true, 'pending_verification', false],
    [false, false, 'pending_verification', false],
    [false, true, 'taken_down', false],
    [false, true, 'verified', false],
  ] as const) {
    await client.query('UPDATE creator_profiles SET is_public=$1,settings=$2', [
      isPublic,
      JSON.stringify({
        claimVerification: { ...claimVerification, proofOnly, status },
      }),
    ]);
    expect((await receiptRecipient('customer'))?.pending).toBe(pending);
  }
});
