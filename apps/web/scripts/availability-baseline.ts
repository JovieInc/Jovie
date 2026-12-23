/**
 * `pnpm availability:baseline` (JOV-17788).
 *
 * Collects every door reachable on main (capabilities, routes, nav items) and
 * compares it with the committed availability baseline.
 *
 *   --check (default)  exit 1 when a live door is missing from the baseline
 *                      (stale entries only print, so two PRs combine safely)
 *   --write            rewrite the baseline file
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAvailabilityBaseline,
  formatAvailabilityBaseline,
} from '@/lib/availability/baseline';
import { collectLiveDoors } from '@/lib/availability/live-doors';
import { buildManifest } from '../../../scripts/artist-launch-contract.mjs';

const BASELINE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../data/availability/availability-baseline.gen.json'
);

function readCommitted(): string | null {
  try {
    return readFileSync(BASELINE_PATH, 'utf8');
  } catch {
    return null;
  }
}

function main(): number {
  const appPageRoutes = buildManifest().inventory.flatMap(entry =>
    entry.kind === 'page' && entry.route ? [entry.route] : []
  );
  const next = buildAvailabilityBaseline(collectLiveDoors({ appPageRoutes }));
  const formatted = formatAvailabilityBaseline(next);
  console.log(
    `[availability-baseline] ${Object.keys(next.doors).length} live doors`
  );

  if (process.argv.includes('--write')) {
    writeFileSync(BASELINE_PATH, formatted);
    console.log(`[availability-baseline] wrote ${BASELINE_PATH}`);
    return 0;
  }

  const committed = readCommitted();
  if (committed === formatted) {
    console.log('[availability-baseline] baseline is current');
    return 0;
  }
  const committedDoors = new Set(
    Object.keys(committed ? JSON.parse(committed).doors : {})
  );
  const liveDoors = Object.keys(next.doors);
  const missing = liveDoors.filter(door => !committedDoors.has(door));
  const live = new Set(liveDoors);
  for (const door of committedDoors) {
    if (!live.has(door)) console.log(`  stale    ${door}`);
  }
  for (const door of missing) console.log(`  missing  ${door}`);
  if (missing.length === 0) return 0;
  console.error(
    '[availability-baseline] live doors missing: run pnpm availability:baseline --write'
  );
  return 1;
}

process.exit(main());
