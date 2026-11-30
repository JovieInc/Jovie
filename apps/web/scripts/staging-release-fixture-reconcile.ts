#!/usr/bin/env tsx
import { parseArgs } from 'node:util';
import { CRAWL_CONTENT_FIXTURE } from '@/lib/synthetic/crawl-content-fixture';
import { assertStagingReleaseFixtureDatabase } from '@/lib/synthetic/staging-release-fixture';

/**
 * Seed only the reserved synthetic profile and released work after staging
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
  process.stdout.write(
    `${JSON.stringify(
      {
        schema: 'jovie.staging-release-fixture-receipt/v1',
        mode: apply ? 'apply' : 'dry-run',
        observedAt: new Date().toISOString(),
        handle: CRAWL_CONTENT_FIXTURE.handle,
        releasePath: `/${CRAWL_CONTENT_FIXTURE.handle}/${CRAWL_CONTENT_FIXTURE.release.slug}`,
        ...result,
      },
      null,
      2
    )}\n`
  );
  if (apply && !result.converged) process.exitCode = 1;
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch(error => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(1);
  });
