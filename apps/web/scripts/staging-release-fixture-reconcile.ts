#!/usr/bin/env tsx
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { GuardEnv } from '@/lib/startup/db-host-guard';
import { CRAWL_CONTENT_FIXTURE } from '@/lib/synthetic/crawl-content-fixture';
import { assertStagingReleaseFixtureDatabase } from '@/lib/synthetic/staging-release-fixture';

/**
 * Seed the reserved public work and optional signed-in test artist after staging
 * migrations. The exact-deployment canary verifies HTTP semantics after build;
 * fetching pages here would risk caching a 404 on the previous deployment.
 */
async function main() {
  const { values } = parseArgs({
    options: { apply: { type: 'boolean', default: false } },
  });
  assertStagingReleaseFixtureDatabase(process.env);
  const { reconcileCrawlContentFixture } = await import(
    '@/lib/synthetic/crawl-content-fixture.server'
  );
  const apply = values.apply === true;
  const result = await reconcileCrawlContentFixture({
    apply,
    scope: 'public-release',
  });
  const { reconcileStagingArtist } = await import('./staging-artist.server');
  const testArtist = await reconcileStagingArtist(apply).catch(() => {
    // Drizzle errors may include bound parameters such as the account address.
    throw new Error(
      'Staging test artist reconciliation failed. Check draft ownership and waitlist state.'
    );
  });
  if (apply && result.converged) await reconcileAdmission(process.env);
  process.stdout.write(
    `${JSON.stringify(
      {
        schema: 'jovie.staging-release-fixture-receipt/v1',
        mode: apply ? 'apply' : 'dry-run',
        observedAt: new Date().toISOString(),
        handle: CRAWL_CONTENT_FIXTURE.handle,
        releasePath: `/${CRAWL_CONTENT_FIXTURE.handle}/${CRAWL_CONTENT_FIXTURE.release.slug}`,
        ...result,
        testArtist,
      },
      null,
      2
    )}\n`
  );
  if (apply && !result.converged) process.exitCode = 1;
}

export async function reconcileAdmission(env: GuardEnv) {
  // Migration 0134 only updated existing rows. Schema-only branches can
  // create the closed default later. Allow room for staging test traffic
  // without refilling used places or changing production's limit of 10.
  assertStagingReleaseFixtureDatabase(env);
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Missing staging database URL.');
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(databaseUrl);
  await sql`
      INSERT INTO waitlist_settings
        (id, auto_accept_enabled, auto_accept_daily_limit, auto_accept_after_days, auto_accept_resets_at)
      VALUES (1, true, 1000, 1, date_trunc('day', now() AT TIME ZONE 'UTC') + interval '1 day')
      ON CONFLICT (id) DO UPDATE SET
        auto_accept_enabled = excluded.auto_accept_enabled,
        auto_accept_daily_limit = excluded.auto_accept_daily_limit,
        auto_accept_after_days = excluded.auto_accept_after_days,
        updated_at = now()
      WHERE (waitlist_settings.auto_accept_enabled, waitlist_settings.auto_accept_daily_limit,
             waitlist_settings.auto_accept_after_days) IS DISTINCT FROM (true, 1000, 1)
    `.catch(() => {
    throw new Error('Failed to reconcile staging admission settings.');
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch(error => {
      process.stderr.write(
        `${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exit(1);
    });
}
