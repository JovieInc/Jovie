// @vitest-environment node
/**
 * A repeat temporary bounce renews the block, on real PostgreSQL (PGlite with
 * the production migrations). Renewal depends on the unique index and on how
 * NULL expiries compare, which a mocked client cannot prove.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
import * as suppressionSchema from '@/lib/db/schema/suppression';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
  withRetry: (operation: () => Promise<unknown>) => operation(),
}));

import { addSuppression, isEmailSuppressed } from './suppression';

const EMAIL = 'fan@example.com';
const PAST = new Date('2020-01-31T00:00:00.000Z');
const SOON = new Date('2999-01-01T00:00:00.000Z');
const LATER = new Date('2999-01-31T00:00:00.000Z');

let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  holder.db = drizzle(client, { schema: suppressionSchema });
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec('delete from email_suppressions');
});

function softBounce(sourceEventId: string, expiresAt: Date) {
  return addSuppression(EMAIL, 'soft_bounce', 'webhook', {
    sourceEventId,
    expiresAt,
  });
}

async function rowCount() {
  const { rows } = await client.query<{ total: number }>(
    'select count(*)::int as total from email_suppressions'
  );
  return rows[0]!.total;
}

describe('repeat suppression of the same address and reason', () => {
  it('blocks again when the earlier temporary bounce has expired', async () => {
    await softBounce('evt_1', PAST);
    expect((await isEmailSuppressed(EMAIL)).suppressed).toBe(false);

    expect((await softBounce('evt_2', LATER)).success).toBe(true);

    expect(await isEmailSuppressed(EMAIL)).toMatchObject({
      suppressed: true,
      reason: 'soft_bounce',
      expiresAt: LATER,
    });
    expect(await rowCount()).toBe(1);
  });

  it('extends a block that is still active and never shortens it', async () => {
    await softBounce('evt_1', SOON);
    await softBounce('evt_2', LATER);
    expect((await isEmailSuppressed(EMAIL)).expiresAt).toEqual(LATER);

    expect(await softBounce('evt_3', SOON)).toEqual({
      success: true,
      alreadyExists: true,
    });
    expect((await isEmailSuppressed(EMAIL)).expiresAt).toEqual(LATER);
  });

  it('keeps a permanent row permanent', async () => {
    await addSuppression(EMAIL, 'soft_bounce', 'manual');

    expect(await softBounce('evt_1', LATER)).toEqual({
      success: true,
      alreadyExists: true,
    });
    expect((await isEmailSuppressed(EMAIL)).expiresAt).toBeNull();
  });
});
