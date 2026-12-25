/**
 * `pnpm availability:baseline` (JOV-17788, frozen by JOV-17792).
 *
 * Collects every door reachable on main (capabilities, routes, nav items,
 * commands) and compares it with the committed availability baseline and the
 * door registry. The baseline is frozen: it only shrinks. A new door goes in
 * `apps/web/data/availability/door-registry.json`, where it stays hidden until
 * the certification ledger certifies it.
 *
 *   --check (default)  exit 1 when a live door is in neither the baseline nor
 *                      the registry (stale entries only print, so two PRs
 *                      combine safely)
 *   --write            drop stale baseline entries; never adds a door
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AVAILABILITY_BASELINE,
  buildAvailabilityBaseline,
  formatAvailabilityBaseline,
} from '@/lib/availability/baseline';
import { collectLiveDoors } from '@/lib/availability/live-doors';
import { DOOR_REGISTRY, DOOR_REGISTRY_PATH } from '@/lib/availability/registry';
import { buildManifest } from '../../../scripts/artist-launch-contract.mjs';

const BASELINE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../data/availability/availability-baseline.gen.json'
);

function main(): number {
  const appPageRoutes = buildManifest().inventory.flatMap(entry =>
    entry.kind === 'page' && entry.route ? [entry.route] : []
  );
  const liveDoors = collectLiveDoors({ appPageRoutes });
  const live = new Set<string>(liveDoors);
  const committed = Object.keys(AVAILABILITY_BASELINE.doors);
  const stale = committed.filter(door => !live.has(door));
  const missing = liveDoors.filter(
    door =>
      !Object.hasOwn(AVAILABILITY_BASELINE.doors, door) &&
      !Object.hasOwn(DOOR_REGISTRY.doors, door)
  );
  console.log(`[availability-baseline] ${liveDoors.length} live doors`);
  for (const door of stale) console.log(`  stale    ${door}`);
  for (const door of missing) console.log(`  missing  ${door}`);

  if (process.argv.includes('--write')) {
    const pruned = buildAvailabilityBaseline(
      committed.filter(door => live.has(door)) as typeof liveDoors
    );
    writeFileSync(BASELINE_PATH, formatAvailabilityBaseline(pruned));
    console.log(`[availability-baseline] wrote ${BASELINE_PATH}`);
  } else if (
    readFileSync(BASELINE_PATH, 'utf8') !==
    formatAvailabilityBaseline(AVAILABILITY_BASELINE)
  ) {
    console.error('[availability-baseline] baseline is not in generated form');
    return 1;
  }

  if (missing.length === 0) return 0;
  console.error(
    `[availability-baseline] new doors must be registered in ${DOOR_REGISTRY_PATH} (the baseline is frozen)`
  );
  return 1;
}

process.exit(main());
