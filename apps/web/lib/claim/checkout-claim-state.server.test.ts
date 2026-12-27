import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ client: null as unknown as PGlite }));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  return { db: orm.drizzle(h.client) };
});

import { readCheckoutClaimState } from './checkout-claim-state.server';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
} from './claim-verification';

const BUYER = '11111111-1111-4111-8111-111111111111';
const SOMEONE_ELSE = '22222222-2222-4222-8222-222222222222';
const waiting = buildClaimVerificationRequest({
  spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
  artistName: 'Mid Artist',
  reach: 3_200,
  paid: false,
  proofOnly: true,
  now: new Date('2026-12-21T08:00:00.000Z'),
});
const as = (status: ClaimVerificationRecord['status']) => ({
  ...waiting,
  status,
});

const addProfile = (record: ClaimVerificationRecord | null, owner = BUYER) =>
  h.client.query('INSERT INTO creator_profiles VALUES ($1, $2)', [
    owner,
    JSON.stringify(record ? { claimVerification: record } : {}),
  ]);

beforeAll(async () => {
  await h.client.exec(
    'CREATE TABLE creator_profiles (user_id uuid, settings jsonb)'
  );
}, 60_000);
beforeEach(() => h.client.exec('TRUNCATE creator_profiles'));
afterAll(() => h.client.close());

it.each([
  ['no profile', [], 'clear'],
  ['a profile that never needed proof', [null], 'clear'],
  ['a confirmed claim', [as('verified')], 'clear'],
  ['a claim still waiting', [waiting], 'proof_pending'],
  ['a rejected claim', [as('rejected')], 'turned_down'],
  ['a page we took down', [as('taken_down')], 'turned_down'],
  [
    'a rejected claim beside a waiting one',
    [as('rejected'), waiting],
    'turned_down',
  ],
  [
    'a rejected claim beside a confirmed one',
    [as('rejected'), as('verified')],
    'clear',
  ],
  [
    'a waiting claim beside a confirmed one',
    [waiting, as('verified')],
    'proof_pending',
  ],
] as const)('%s: %j is %s', async (_name, records, expected) => {
  for (const record of records) await addProfile(record);

  await expect(readCheckoutClaimState(BUYER)).resolves.toBe(expected);
});

it("ignores another account's claim", async () => {
  await addProfile(as('rejected'), SOMEONE_ELSE);

  await expect(readCheckoutClaimState(BUYER)).resolves.toBe('clear');
});
