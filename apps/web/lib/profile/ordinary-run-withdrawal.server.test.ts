// @vitest-environment node

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it, vi } from 'vitest';

const dbMock = vi.hoisted(() => ({
  query: vi.fn(),
  atomic: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => ({ query: dbMock.query }),
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: dbMock.atomic,
}));
vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: dbMock.invalidate,
}));
vi.mock('@/lib/profile/opaque-internal-profile-handle.server', () => ({
  resolveOpaqueInternalProfileUsername: async () => ({ action: 'serve' }),
}));
vi.mock('@/lib/services/profile', () => ({
  getProfileWithLinks: async () => ({
    username: 'run-musician',
    displayName: 'Run-owned marker',
    usernameNormalized: 'run-musician',
    isPublic: true,
    avatarUrl: null,
  }),
}));

import { GET as Image } from '@/app/[username]/opengraph-image/route';
import type { DbOrTransaction } from '@/lib/db';
import { gateProfilePublicationAtEdge } from '@/lib/routing/profile-publication-edge';
import { readOrdinaryRunPublicationBinding } from './ordinary-run-custody.server';
import { reconcileOrdinaryRunPublications } from './ordinary-run-withdrawal.server';
import { readProfilePublished } from './publication-read';

const run = {
  leaseId: '00000000-0000-4000-8000-000000000001',
  runId: 'walk-local',
  appUserId: '00000000-0000-4000-8000-000000000002',
  providerId: 'provider-local',
  profileId: '00000000-0000-4000-8000-000000000003',
  handle: 'run-musician',
};
const fixtureEmail =
  'browse-ready+synthetic-prodcert-l01234567890123456789@jov.ie';

it('denies cached HTML and the literal unfurl after runner loss; retries only the bound profile withdrawal', async () => {
  const pg = new PGlite();
  const db = drizzle(pg);
  const databaseUrl = 'postgres://127.0.0.1:1/ordinary_run_test';
  const read = (handle: string) =>
    readProfilePublished(handle, { databaseUrl });
  vi.stubEnv('DATABASE_URL', databaseUrl);
  vi.stubEnv('NODE_ENV', 'production');
  dbMock.query.mockImplementation(
    async (query: string, params: unknown[]) =>
      (await pg.query(query, params)).rows
  );
  dbMock.atomic.mockImplementation(
    (fn: (tx: DbOrTransaction) => Promise<unknown>) =>
      db.transaction(tx => fn(tx as unknown as DbOrTransaction))
  );
  dbMock.invalidate.mockRejectedValueOnce(new Error('cache unavailable'));

  const pagePath = `/${run.handle}`;
  const imagePath = `${pagePath}/opengraph-image?fixture=original`;
  const cachedBody = `<h1>Run-owned marker</h1><meta property="og:image" content="${imagePath}">`;
  const app = createServer(async (req, res) => {
    try {
      const path = req.url;
      const gate =
        path === imagePath
          ? null
          : await gateProfilePublicationAtEdge(
              { method: 'GET', nextUrl: new URL(`http://localhost${path}`) },
              read
            );
      const response =
        path === imagePath
          ? await Image(new Request(`http://localhost${imagePath}`), {
              params: Promise.resolve({ username: run.handle }),
            })
          : gate?.headers.get('x-middleware-rewrite')?.endsWith('/profile-miss')
            ? new Response('Not found', { status: 404, headers: gate.headers })
            : (gate ?? new Response(cachedBody));
      const body = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
    } catch (error) {
      if (res.headersSent) res.destroy();
      else
        res
          .writeHead(500)
          .end(error instanceof Error ? error.stack : String(error));
    }
  });
  const runner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  const runnerExit = once(runner, 'exit');
  try {
    await pg.exec(`
      create table users (
        id uuid primary key, email text not null, better_auth_user_id text,
        account_class text, created_at timestamp not null, deleted_at timestamp,
        is_admin boolean not null default false, admin_expires_at timestamp,
        plan text not null default 'trial', billing_version integer not null default 4
      );
      create table ba_users (id text primary key, email text, email_verified boolean);
      create table creator_profiles (
        id uuid primary key, user_id uuid, username_normalized text,
        is_public boolean, settings jsonb, created_at timestamp, updated_at timestamp
      );
      create table test_account_leases (
        id uuid primary key, owner text, run_id text, email text, purpose text,
        created_at timestamp, expires_at timestamp, released_at timestamp, closed_at timestamp
      );
    `);
    await pg.query(
      `insert into test_account_leases values
        ($1, 'launch-pass', $2, $3, 'walk', now() - interval '2 minutes', now() + interval '1 hour', null, null)`,
      [run.leaseId, run.runId, fixtureEmail]
    );
    await pg.query(
      `insert into users (id, email, better_auth_user_id, account_class, created_at)
        values ($1, $2, $3, 'internal', now() - interval '1 minute')`,
      [run.appUserId, fixtureEmail, run.providerId]
    );
    await pg.query('insert into ba_users values ($1, $2, true)', [
      run.providerId,
      fixtureEmail,
    ]);
    await pg.query(
      `insert into creator_profiles values
        ($1, $2, $3, false, '{}', now(), now()),
        ('00000000-0000-4000-8000-000000000004', $2, 'other-profile', true, '{}', now(), now())`,
      [run.profileId, run.appUserId, run.handle]
    );

    const binding = await db.transaction(async tx => {
      const testTx = tx as unknown as DbOrTransaction;
      expect(
        await readOrdinaryRunPublicationBinding(testTx, {
          ...run,
          runId: 'wrong',
        })
      ).toBeNull();
      return readOrdinaryRunPublicationBinding(testTx, run);
    });
    expect(binding).toMatchObject({ ...run, state: 'active' });
    if (!binding) throw new Error('Missing synthetic custody');
    expect(await read(run.handle)).toBe(false);
    expect(await read('other-profile')).toBe(false);

    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    const address = app.address();
    if (!address || typeof address === 'string')
      throw new Error('No loopback address');
    const base = `http://127.0.0.1:${address.port}`;
    const { rows: clock } = await pg.query<{ now: number }>(
      'select floor(extract(epoch from statement_timestamp()) * 1000)::double precision as now'
    );
    const deadline = clock[0].now + 3500;
    await pg.query(
      `update creator_profiles set is_public=true, settings=$2 where id=$1`,
      [
        run.profileId,
        {
          ordinaryRunPublication: { ...binding, publicUntilMs: deadline },
          testProfileDirectUrlExempt: true,
          searchable: true,
        },
      ]
    );
    await pg.query(
      `update creator_profiles set settings=$1 where username_normalized='other-profile'`,
      [{ ordinaryRunPublication: { ...binding, publicUntilMs: 0 } }]
    );
    const html = await fetch(base + pagePath);
    const htmlBody = await html.text();
    expect(htmlBody).toBe(cachedBody);
    const advertised = htmlBody.match(
      /property="og:image" content="([^"]+)"/
    )?.[1];
    if (!advertised) throw new Error('Missing original image URL');
    const originalUrl = new URL(advertised, base);
    const png = await fetch(originalUrl);
    const originalImage = Buffer.from(await png.arrayBuffer());
    expect(
      png.status,
      png.status === 500 ? originalImage.toString() : undefined
    ).toBe(200);
    expect(png.headers.get('content-type')).toContain('image/png');

    runner.kill('SIGKILL');
    expect(await runnerExit).toEqual([null, 'SIGKILL']);
    await setTimeout(3580);

    const expiredHtml = await fetch(base + pagePath);
    expect(expiredHtml.status).toBe(404);
    expect(expiredHtml.headers.get('cache-control')).toContain('no-store');
    expect(await expiredHtml.text()).not.toContain('Run-owned marker');
    const expiredImage = await fetch(originalUrl);
    expect(expiredImage.status).toBe(404);
    expect(expiredImage.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await expiredImage.arrayBuffer())).not.toEqual(
      originalImage
    );

    await expect(reconcileOrdinaryRunPublications()).rejects.toThrow(
      'cache unavailable'
    );
    const profileSettings = async () =>
      (
        await pg.query<{ settings: Record<string, unknown> }>(
          'select settings from creator_profiles where id=$1',
          [run.profileId]
        )
      ).rows[0].settings;
    expect(await profileSettings()).toEqual({
      ordinaryRunPublication: {
        ...binding,
        state: 'withdrawn',
        publicUntilMs: deadline,
      },
      searchable: false,
    });
    await expect(reconcileOrdinaryRunPublications()).resolves.toEqual({
      withdrawn: 0,
      settled: 1,
    });
    expect(await profileSettings()).toEqual({
      ordinaryRunPublication: {
        ...binding,
        state: 'settled',
        publicUntilMs: deadline,
      },
      searchable: false,
    });
    expect(
      (
        await pg.query(
          'select username_normalized as handle, is_public from creator_profiles order by handle'
        )
      ).rows
    ).toEqual([
      { handle: 'other-profile', is_public: true },
      { handle: run.handle, is_public: false },
    ]);
    expect(
      (await pg.query('select plan, billing_version from users')).rows
    ).toEqual([{ plan: 'trial', billing_version: 4 }]);
  } finally {
    if (!runner.killed) runner.kill('SIGKILL');
    app.close();
    await pg.close();
    vi.unstubAllEnvs();
  }
}, 20_000);
