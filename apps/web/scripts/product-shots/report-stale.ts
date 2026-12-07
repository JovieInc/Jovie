/**
 * Reports product shots whose sources changed since they were rendered.
 *
 *   pnpm --filter @jovie/web exec tsx scripts/product-shots/report-stale.ts
 *
 * Runs after merge (Product Screenshots workflow, `product-shots-freshness`
 * job), never in the merge queue: a stale marketing image is a repair, not a
 * reason to bounce every PR queued behind the one that changed a screen. The
 * job turns a non-empty list into one remediation issue and the next fresh run
 * resolves it. Only --check (used after rendering) fails on staleness. Results go
 * to stdout and, in Actions, to GITHUB_OUTPUT as `stale_ids` and `detail`.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRODUCT_SHOTS,
  type ProductShotSpec,
} from '../../lib/screenshots/product-shots';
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

export interface ReportStaleOptions {
  readonly repoRoot?: string;
  readonly shots?: readonly ProductShotSpec[];
  readonly manifest?: Readonly<Record<string, ShotManifestEntry | undefined>>;
  readonly outputPath?: string;
  readonly log?: (line: string) => void;
}

/** Writes the stale list and summary; returns the stale ids. Never throws on staleness. */
export function reportStale(options: ReportStaleOptions = {}): string[] {
  const manifest =
    options.manifest ??
    (
      JSON.parse(
        readFileSync(
          path.join(WEB_ROOT, 'lib/screenshots/product-shots.manifest.json'),
          'utf8'
        )
      ) as { shots: Record<string, ShotManifestEntry> }
    ).shots;
  const ids = staleShotIds(
    options.repoRoot ?? REPO_ROOT,
    options.shots ?? PRODUCT_SHOTS,
    manifest
  );
  const detail = staleDetail(ids);
  (options.log ?? console.log)(detail);
  const output =
    'outputPath' in options ? options.outputPath : process.env.GITHUB_OUTPUT;
  if (output) {
    appendFileSync(output, `stale_ids=${ids.join(',')}\ndetail=${detail}\n`);
  }
  return ids;
}

export function runStaleReport(
  args: readonly string[],
  options?: ReportStaleOptions
): number {
  const ids = reportStale(options);
  return args.includes('--check') && ids.length > 0 ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  process.exitCode = runStaleReport(process.argv.slice(2));
}
