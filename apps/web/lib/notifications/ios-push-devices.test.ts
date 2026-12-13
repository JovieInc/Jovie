// @vitest-environment node
import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { iosPushDevices } from '@/lib/db/schema/ios-push-devices';
import { registerIosPushDevice } from './ios-push-devices';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock('@/lib/utils/pii-encryption', () => ({
  encryptPII: () => 'encrypted-test-token',
}));

const firstOwner = '11111111-1111-4111-8111-111111111111';
const secondOwner = '22222222-2222-4222-8222-222222222222';
let client: PGlite;
let database: ReturnType<typeof drizzle>;

beforeAll(async () => {
  client = new PGlite();
  database = drizzle(client);
  holder.db = database;
  await client.exec(`
    CREATE TABLE ba_users (id text PRIMARY KEY);
    CREATE TABLE users (id uuid PRIMARY KEY, better_auth_user_id text NOT NULL);
    INSERT INTO ba_users VALUES ('first'), ('second');
    INSERT INTO users VALUES ('${firstOwner}', 'first'), ('${secondOwner}', 'second');
  `);
  for (const migration of [
    '0107_recipient_preferences',
    '0121_exotic_cobalt_man',
    '0198_ios_approval_public_key',
  ]) {
    await client.exec(
      readFileSync(
        new URL(`../../drizzle/migrations/${migration}.sql`, import.meta.url),
        'utf8'
      )
    );
  }
});

afterAll(async () => {
  await client?.close();
});

it('replaces the public key on enrollment and clears it when a legacy client changes owners', async () => {
  const registration = {
    token: 'ab'.repeat(32),
    environment: 'sandbox',
    timezone: 'America/Los_Angeles',
    userId: firstOwner,
  } as const;
  const firstKey = createECDH('prime256v1')
    .generateKeys()
    .toString('base64url');
  const nextKey = createECDH('prime256v1').generateKeys().toString('base64url');

  await registerIosPushDevice({ ...registration, approvalPublicKey: firstKey });
  expect(await database.select().from(iosPushDevices)).toMatchObject([
    { userId: firstOwner, approvalPublicKey: firstKey },
  ]);

  await registerIosPushDevice({ ...registration, approvalPublicKey: nextKey });
  await registerIosPushDevice(registration);
  expect(await database.select().from(iosPushDevices)).toMatchObject([
    { userId: firstOwner, approvalPublicKey: nextKey },
  ]);

  await registerIosPushDevice({ ...registration, userId: secondOwner });
  expect(await database.select().from(iosPushDevices)).toMatchObject([
    { userId: secondOwner, approvalPublicKey: null },
  ]);
});
