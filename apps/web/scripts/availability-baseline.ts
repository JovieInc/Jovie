/**
 * Writes the day-zero availability baseline (JOV-17788).
 *
 * Run it on a checkout of the build production serves, never on main, so a
 * door that exists only on main is not grandfathered:
 *
 *   pnpm --filter @jovie/web exec tsx scripts/availability-baseline.ts \
 *     --served-build <sha from https://jov.ie/api/version> --out <path>
 *
 * The output lists every door that served build can reach. It is cut once:
 * afterwards the baseline only shrinks from lib/availability/day-zero.ts, and
 * a certified door is exposed by its certification evidence, not by growth.
 */
import { writeFileSync } from 'node:fs';
import { collectDoors } from '@/lib/availability/doors';
import type { AvailabilityBaseline } from '@/lib/availability/resolve';

function arg(name: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index > 0 ? process.argv[index + 1] : undefined;
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

const baseline: AvailabilityBaseline = {
  schema: 'jovie-availability-baseline/v1',
  servedBuild: arg('served-build'),
  generatedAt: new Date().toISOString(),
  grandfathered: collectDoors(),
};
writeFileSync(arg('out'), `${JSON.stringify(baseline, null, 2)}\n`);
console.log(
  `${baseline.grandfathered.length} doors grandfathered from ${baseline.servedBuild}`
);
