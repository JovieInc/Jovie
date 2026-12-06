/**
 * Reports product shots whose sources changed since they were rendered.
 *
 *   pnpm --filter @jovie/web exec tsx scripts/product-shots/report-stale.ts
 *
 * Runs after merge (Product Screenshots workflow, `product-shots-freshness`
 * job), never in the merge queue: a stale marketing image is a repair, not a
 * reason to bounce every PR queued behind the one that changed a screen. The
 * job turns a non-empty list into one remediation issue and the next fresh run
 * resolves it. Exit code is always 0 so the run stays green; the result goes
 * to stdout and, in Actions, to GITHUB_OUTPUT as `stale_ids` and `detail`.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT_SHOTS } from '../../lib/screenshots/product-shots';
import { type ShotManifestEntry, staleShotIds } from './plan';

const WEB_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');

export function staleDetail(ids: readonly string[]): string {
  if (ids.length === 0) return 'All product shots match their sources.';
  return `Stale product shots: ${ids.join(', ')}. Re-render with pnpm --filter @jovie/web shots:render --stale against the screenshots.yml production build, commit public/product-shots and product-shots.manifest.json.`;
}

function main() {
  const manifest = JSON.parse(
    readFileSync(
      path.join(WEB_ROOT, 'lib/screenshots/product-shots.manifest.json'),
      'utf8'
    )
  ) as { shots: Record<string, ShotManifestEntry> };
  const ids = staleShotIds(REPO_ROOT, PRODUCT_SHOTS, manifest.shots);
  const detail = staleDetail(ids);
  console.log(detail);
  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    appendFileSync(output, `stale_ids=${ids.join(',')}\ndetail=${detail}\n`);
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main();
}
