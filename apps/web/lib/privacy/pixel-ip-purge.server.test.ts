import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
}));

vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  const db: ReturnType<typeof drizzle> = orm.drizzle(h.client);
  // The Neon driver reports updated rows as rowCount; PGlite as affectedRows.
  const execute = async (query: Parameters<typeof db.execute>[0]) => {
    const result = await db.execute(query);
    return { ...result, rowCount: result.affectedRows };
  };
  return { db: { execute } };
});

import { purgeOldPixelIps } from './pixel-ip-purge.server';

beforeAll(async () => {
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await h.client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
}, 180_000);
afterAll(async () => h.client.close());

it('clears every raw address older than 48 hours, past one batch, and keeps the rest', async () => {
  await h.client.exec(`
    INSERT INTO creator_profiles (id, creator_type, username, username_normalized)
      VALUES ('11111111-1111-4111-8111-111111111111', 'artist', 'a', 'a');
    INSERT INTO pixel_events
      (profile_id, session_id, event_type, client_ip, ip_hash, created_at)
      SELECT '11111111-1111-4111-8111-111111111111', gen_random_uuid(),
        'page_view', '203.0.113.7', 'hash', NOW() - INTERVAL '3 days'
      FROM generate_series(1, 1500);
    INSERT INTO pixel_events
      (profile_id, session_id, event_type, client_ip, ip_hash, created_at)
      VALUES ('11111111-1111-4111-8111-111111111111', gen_random_uuid(),
        'page_view', '203.0.113.8', 'hash', NOW() - INTERVAL '1 hour');
  `);

  await expect(purgeOldPixelIps()).resolves.toEqual({ purged: 1500 });

  const { rows } = await h.client.query(
    'SELECT client_ip, count(*)::int AS n, count(ip_hash)::int AS hashed FROM pixel_events GROUP BY 1 ORDER BY 2'
  );
  expect(rows).toEqual([
    { client_ip: '203.0.113.8', n: 1, hashed: 1 },
    { client_ip: null, n: 1500, hashed: 1500 },
  ]);
});
